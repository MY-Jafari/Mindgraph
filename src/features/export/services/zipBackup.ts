import JSZip from 'jszip';
import { z } from 'zod';
import { db } from '@/shared/db';
import type { Project, RecentProjectMeta, DBSchemaContent } from '@/features/projects/types';
import type { FileBlobRecord, LinkPreviewRecord, AppSettingRecord } from '@/shared/db';
import { cloneProjectWithNewIds } from '@/features/projects/cloneProject';
import { extractProjectBlobIds } from '@/features/projects/projectBlobs';
import type { ConflictResolution } from '@/features/projects/projectStore';
import {
  migrateProject,
  SQLDialectSchema,
  NamingConventionSchema,
} from '@/features/projects/schema';

const MAX_BACKUP_BYTES = 512 * 1024 * 1024;
const MAX_BLOB_BYTES = 100 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 10_000;
const MAX_PROJECTS = 1000;
const MAX_JSON_CHARS = 100 * 1024 * 1024;

const ManifestSchema = z.object({
  appName: z.literal('Mindgraph'),
  version: z.number().int().min(1).max(1),
  exportedAt: z.string(),
  stats: z
    .object({
      projects: z.number(),
      documents: z.number(),
      blobs: z.number(),
      settings: z.number(),
      linkPreviews: z.number(),
    })
    .optional(),
});

const AppSettingsSchema = z.object({
  linkPreviewProviderUrl: z
    .string()
    .max(2000)
    .url()
    .refine((value) => value.startsWith('https://'), 'Preview provider must use HTTPS'),
  disableThirdPartyPreviews: z.boolean(),
  defaultDialect: SQLDialectSchema,
  namingConvention: NamingConventionSchema,
});

const SettingSchema = z.object({
  key: z.string().min(1).max(200),
  value: z.unknown(),
});

const LinkPreviewSchema = z.object({
  url: z.string().max(4000).url(),
  title: z.string().max(1000),
  description: z.string().max(10_000).optional(),
  image: z.string().max(4000).url().optional(),
  favicon: z.string().max(4000).url().optional(),
  domain: z.string().max(500),
  provider: z.string().max(500).optional(),
  updatedAt: z.string(),
  isFailed: z.boolean().optional(),
  expiresAt: z.number().optional(),
});

const BlobMetaSchema = z.object({
  id: z.string().min(1).max(200).regex(/^[A-Za-z0-9._-]+$/),
  name: z.string().max(500),
  mimeType: z.string().max(200),
  size: z.number().nonnegative().max(MAX_BLOB_BYTES),
  createdAt: z.string().optional(),
});

function parseJsonArray(text: string | undefined, label: string): unknown[] {
  if (!text) return [];
  if (text.length > MAX_JSON_CHARS) {
    throw new Error(`Invalid backup: ${label} is too large`);
  }
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) {
    throw new Error(`Invalid backup: ${label} must be an array`);
  }
  return parsed;
}

function isHttpUrl(value: string | undefined): boolean {
  if (!value) return true;
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export interface ConflictItemSummary {
  projectId: string;
  projectName: string;
}

export type ConflictResolver = (conflict: {
  projectId: string;
  projectName: string;
  existingUpdatedAt?: string;
  incomingUpdatedAt?: string;
  conflictCount?: number;
  conflicts?: ConflictItemSummary[];
}) => Promise<ConflictResolution>;

export interface ZipBackupManifest {
  appName: string;
  version: number;
  exportedAt: string;
  stats: {
    projects: number;
    documents: number;
    blobs: number;
    settings: number;
    linkPreviews: number;
  };
}

export interface ZipBackupOptions {
  /** If provided, only export/restore the projects matching these IDs. */
  projectIds?: string[];
  /** Defaults to true for full backup/restore, false for selective project backup/restore. */
  includeSettings?: boolean;
  /** Defaults to true for full backup/restore, false for selective project backup/restore. */
  includeLinkPreviews?: boolean;
}

export interface ZipBackupProjectSummary {
  id: string;
  name: string;
  description: string;
  updatedAt: string;
  documentCount: number;
  documentTypes: Array<'mindtree' | 'dbschema'>;
  tableCount: number;
  snapshotCount: number;
  existsLocally: boolean;
  existingUpdatedAt?: string;
}

export interface ZipBackupInspection {
  manifest: z.infer<typeof ManifestSchema>;
  projects: ZipBackupProjectSummary[];
  blobsCount: number;
  settingsCount: number;
  linkPreviewsCount: number;
}

interface ParsedZipArchive {
  zip: JSZip;
  manifest: z.infer<typeof ManifestSchema>;
  validatedProjects: Project[];
  rawSettings: unknown[];
  rawLinkPreviews: unknown[];
}

async function parseAndValidateZipArchive(file: File | Blob): Promise<ParsedZipArchive> {
  if (file.size > MAX_BACKUP_BYTES) {
    throw new Error('Invalid backup: archive exceeds the 512MB limit');
  }

  const zip = await JSZip.loadAsync(file);
  const entryNames = Object.keys(zip.files);
  if (entryNames.length > MAX_ARCHIVE_ENTRIES) {
    throw new Error('Invalid backup: too many archive entries');
  }

  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) {
    throw new Error('Invalid backup file: manifest.json is missing');
  }

  const manifestText = await manifestFile.async('text');
  let manifest: z.infer<typeof ManifestSchema>;
  try {
    manifest = ManifestSchema.parse(JSON.parse(manifestText));
  } catch {
    throw new Error('Unsupported or corrupt backup manifest');
  }

  const projectsText = await zip.file('projects.json')?.async('text');
  const documentsText = await zip.file('documents.json')?.async('text');
  const settingsText = await zip.file('settings.json')?.async('text');
  const linkPreviewsText = await zip.file('linkPreviews.json')?.async('text');

  const rawProjects = parseJsonArray(projectsText, 'projects.json').slice(0, MAX_PROJECTS + 1);
  if (rawProjects.length > MAX_PROJECTS) {
    throw new Error(`Invalid backup: more than ${MAX_PROJECTS} projects`);
  }
  const rawDocuments = parseJsonArray(documentsText, 'documents.json');
  const rawSettings = parseJsonArray(settingsText, 'settings.json');
  const rawLinkPreviews = parseJsonArray(linkPreviewsText, 'linkPreviews.json');
  if (rawDocuments.length > 5000 || rawSettings.length > 1000 || rawLinkPreviews.length > 5000) {
    throw new Error('Invalid backup: too many records in one of the archives');
  }

  // Every project goes through the same validation + migration pipeline as a
  // normal .mindgraph import. Blindly casting ZIP JSON is unsafe and can inject
  // invalid/crashing documents or malicious link-preview settings.
  const validatedProjects: Project[] = [];
  for (const [index, rawProject] of rawProjects.entries()) {
    try {
      const project = migrateProject(rawProject);
      const associatedDocs = rawDocuments.filter((doc) => {
        const record = doc as Record<string, unknown>;
        return record.projectId === project.id;
      });

      if (associatedDocs.length > 0) {
        const merged = migrateProject({
          ...project,
          documents: associatedDocs,
        });
        validatedProjects.push(merged);
      } else {
        validatedProjects.push(project);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unknown validation error';
      throw new Error(`Invalid project #${index + 1} in backup: ${message}`);
    }
  }

  const seenProjectIds = new Set<string>();
  for (const project of validatedProjects) {
    if (seenProjectIds.has(project.id)) {
      throw new Error(`Invalid backup: duplicate project id "${project.id}"`);
    }
    seenProjectIds.add(project.id);
  }

  return {
    zip,
    manifest,
    validatedProjects,
    rawSettings,
    rawLinkPreviews,
  };
}

/**
 * Inspects a Mindgraph backup ZIP archive without writing anything to storage,
 * allowing users to choose a single project to restore.
 */
export async function inspectZipBackup(file: File | Blob): Promise<ZipBackupInspection> {
  const { zip, manifest, validatedProjects, rawSettings, rawLinkPreviews } =
    await parseAndValidateZipArchive(file);

  const projects: ZipBackupProjectSummary[] = [];
  for (const project of validatedProjects) {
    let existing: Project | undefined;
    try {
      existing = await db.projects.get(project.id);
    } catch {
      // Ignore DB lookup errors in non-browser/test environments
    }

    let tableCount = 0;
    let snapshotCount = 0;
    for (const doc of project.documents) {
      if (doc.type === 'dbschema') {
        const content = doc.content as DBSchemaContent;
        tableCount += content.tables?.length || 0;
        snapshotCount += content.snapshots?.length || 0;
      }
    }

    projects.push({
      id: project.id,
      name: project.name,
      description: project.description,
      updatedAt: project.updatedAt,
      documentCount: project.documents.length,
      documentTypes: Array.from(new Set(project.documents.map((d) => d.type))),
      tableCount,
      snapshotCount,
      existsLocally: Boolean(existing),
      existingUpdatedAt: existing?.updatedAt,
    });
  }

  let blobsCount = 0;
  const blobManifestFile = zip.folder('blobs')?.file('manifest.json');
  if (blobManifestFile) {
    try {
      const parsed = JSON.parse(await blobManifestFile.async('text'));
      if (Array.isArray(parsed)) blobsCount = parsed.length;
    } catch {
      blobsCount = 0;
    }
  }

  return {
    manifest,
    projects,
    blobsCount,
    settingsCount: rawSettings.length,
    linkPreviewsCount: rawLinkPreviews.length,
  };
}

/**
 * Creates a complete or single-project ZIP archive backup of Mindgraph data.
 */
export async function exportFullZipBackup(options?: ZipBackupOptions): Promise<Blob> {
  const zip = new JSZip();
  const isSelective = Boolean(options?.projectIds && options.projectIds.length > 0);
  const selectedIdSet = isSelective ? new Set(options!.projectIds!) : null;
  const includeSettings = options?.includeSettings ?? !isSelective;
  const includeLinkPreviews = options?.includeLinkPreviews ?? !isSelective;

  const [allProjects, allRecentProjects, allSettings, allFileBlobs, allLinkPreviews] =
    await Promise.all([
      db.projects.toArray(),
      db.recentProjects.toArray(),
      includeSettings ? db.settings.toArray() : Promise.resolve([]),
      db.fileBlobs.toArray(),
      includeLinkPreviews ? db.linkPreviews.toArray() : Promise.resolve([]),
    ]);

  const projects = selectedIdSet
    ? allProjects.filter((p) => selectedIdSet.has(p.id))
    : allProjects;

  if (selectedIdSet && projects.length === 0) {
    throw new Error('Selected project was not found in local storage.');
  }

  const recentProjects = selectedIdSet
    ? allRecentProjects.filter((r) => selectedIdSet.has(r.id))
    : allRecentProjects;

  let fileBlobs = allFileBlobs;
  if (selectedIdSet) {
    const referencedBlobIds = new Set<string>();
    for (const proj of projects) {
      for (const blobId of extractProjectBlobIds(proj)) {
        referencedBlobIds.add(blobId);
      }
    }
    fileBlobs = allFileBlobs.filter((b) => referencedBlobIds.has(b.id));
  }

  const settings = allSettings;
  const linkPreviews = allLinkPreviews;
  const allDocuments = projects.flatMap((p) => p.documents || []);

  const manifest: ZipBackupManifest = {
    appName: 'Mindgraph',
    version: 1,
    exportedAt: new Date().toISOString(),
    stats: {
      projects: projects.length,
      documents: allDocuments.length,
      blobs: fileBlobs.length,
      settings: settings.length,
      linkPreviews: linkPreviews.length,
    },
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('projects.json', JSON.stringify(projects, null, 2));
  zip.file('documents.json', JSON.stringify(allDocuments, null, 2));
  zip.file('recentProjects.json', JSON.stringify(recentProjects, null, 2));
  zip.file('settings.json', JSON.stringify(settings, null, 2));
  zip.file('linkPreviews.json', JSON.stringify(linkPreviews, null, 2));

  // Store binary blobs with their metadata
  const blobsFolder = zip.folder('blobs');
  const blobMetadata: Array<Omit<FileBlobRecord, 'data'>> = [];

  if (blobsFolder) {
    for (const blobRecord of fileBlobs) {
      blobMetadata.push({
        id: blobRecord.id,
        name: blobRecord.name,
        mimeType: blobRecord.mimeType,
        size: blobRecord.size,
        createdAt: blobRecord.createdAt,
      });
      blobsFolder.file(`${blobRecord.id}`, blobRecord.data);
    }
    blobsFolder.file('manifest.json', JSON.stringify(blobMetadata, null, 2));
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return zipBlob;
}

/**
 * Restores all or selected projects from a Mindgraph backup ZIP.
 * When multiple projects conflict with existing local projects, prompts the user
 * ONLY ONCE and applies that choice across all conflicting projects.
 */
export async function restoreFullZipBackup(
  file: File | Blob,
  onConflict?: ConflictResolver,
  options?: ZipBackupOptions
): Promise<{
  projectsCount: number;
  documentsCount: number;
  blobsCount: number;
}> {
  const { zip, validatedProjects, rawSettings, rawLinkPreviews } =
    await parseAndValidateZipArchive(file);

  const isSelective = Boolean(options?.projectIds && options.projectIds.length > 0);
  const selectedIdSet = isSelective ? new Set(options!.projectIds!) : null;
  const includeSettings = options?.includeSettings ?? !isSelective;
  const includeLinkPreviews = options?.includeLinkPreviews ?? !isSelective;

  const targetProjects = selectedIdSet
    ? validatedProjects.filter((p) => selectedIdSet.has(p.id))
    : validatedProjects;

  if (selectedIdSet && targetProjects.length === 0) {
    throw new Error('Selected project was not found in the backup archive.');
  }

  // Detect all conflicts upfront so we ask the user ONLY ONCE for the whole restore.
  const conflicts: Array<{ project: Project; existing: Project }> = [];
  const nonConflicting: Project[] = [];

  for (const proj of targetProjects) {
    let existing: Project | undefined;
    try {
      existing = await db.projects.get(proj.id);
    } catch {
      // In testing or environments without DB, continue
    }

    if (existing && onConflict) {
      conflicts.push({ project: proj, existing });
    } else {
      nonConflicting.push(proj);
    }
  }

  const finalProjects: Project[] = [...nonConflicting];

  if (conflicts.length > 0 && onConflict) {
    const first = conflicts[0];
    const resolution = await onConflict({
      projectId: first.project.id,
      projectName: first.project.name,
      existingUpdatedAt: first.existing.updatedAt,
      incomingUpdatedAt: first.project.updatedAt,
      conflictCount: conflicts.length,
      conflicts: conflicts.map((c) => ({
        projectId: c.project.id,
        projectName: c.project.name,
      })),
    });

    for (const { project } of conflicts) {
      if (resolution === 'keep-local') {
        continue;
      } else if (resolution === 'replace') {
        finalProjects.push(project);
      } else if (resolution === 'import-as-copy') {
        finalProjects.push(cloneProjectWithNewIds(project));
      }
    }
  }

  const finalRecentProjects: RecentProjectMeta[] = finalProjects.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    updatedAt: p.updatedAt,
    documentCount: p.documents.length,
    documentTypes: Array.from(new Set(p.documents.map((d) => d.type))),
  }));

  const settings: AppSettingRecord[] = [];
  if (includeSettings) {
    for (const raw of rawSettings) {
      const parsedSetting = SettingSchema.safeParse(raw);
      if (!parsedSetting.success) continue;
      if (parsedSetting.data.key !== 'app_settings') continue;
      const parsedValue = AppSettingsSchema.safeParse(parsedSetting.data.value);
      if (!parsedValue.success) continue;
      // Never let an untrusted archive redirect link-preview requests to an
      // arbitrary host. Other preferences are safe to restore.
      settings.push({
        key: 'app_settings',
        value: {
          ...parsedValue.data,
          linkPreviewProviderUrl: 'https://api.microlink.io/?url=',
        },
      });
    }
  }

  const linkPreviews: LinkPreviewRecord[] = [];
  if (includeLinkPreviews) {
    for (const raw of rawLinkPreviews) {
      const parsedPreview = LinkPreviewSchema.safeParse(raw);
      if (!parsedPreview.success) continue;
      if (
        !isHttpUrl(parsedPreview.data.url) ||
        !isHttpUrl(parsedPreview.data.image) ||
        !isHttpUrl(parsedPreview.data.favicon)
      ) {
        continue;
      }
      linkPreviews.push(parsedPreview.data);
    }
  }

  // Parse blobs (for selective restore, only restore blobs referenced by restored projects)
  let allowedBlobIds: Set<string> | null = null;
  if (isSelective) {
    allowedBlobIds = new Set<string>();
    for (const proj of finalProjects) {
      for (const blobId of extractProjectBlobIds(proj)) {
        allowedBlobIds.add(blobId);
      }
    }
  }

  const blobsFolder = zip.folder('blobs');
  const blobsToRestore: FileBlobRecord[] = [];
  let totalBlobBytes = 0;

  if (blobsFolder && (allowedBlobIds === null || allowedBlobIds.size > 0)) {
    const blobManifestFile = blobsFolder.file('manifest.json');
    if (blobManifestFile) {
      const blobManifestText = await blobManifestFile.async('text');
      const parsedMetadata = z.array(BlobMetaSchema).max(5000).safeParse(JSON.parse(blobManifestText));
      if (!parsedMetadata.success) {
        throw new Error('Invalid backup: blob manifest is corrupt');
      }

      for (const meta of parsedMetadata.data) {
        if (allowedBlobIds !== null && !allowedBlobIds.has(meta.id)) continue;
        const fileInZip = blobsFolder.file(meta.id);
        if (!fileInZip) continue;
        const blobData = await fileInZip.async('blob');
        totalBlobBytes += blobData.size;
        if (blobData.size > MAX_BLOB_BYTES || totalBlobBytes > MAX_BACKUP_BYTES) {
          throw new Error('Invalid backup: blob payload exceeds the safety limit');
        }
        blobsToRestore.push({
          ...meta,
          createdAt: meta.createdAt || new Date().toISOString(),
          data: blobData,
        });
      }
    }
  }

  // Restore in a single transaction
  await db.transaction('rw', [db.projects, db.recentProjects, db.settings, db.fileBlobs, db.linkPreviews], async () => {
    if (finalProjects.length > 0) await db.projects.bulkPut(finalProjects);
    if (finalRecentProjects.length > 0) await db.recentProjects.bulkPut(finalRecentProjects);
    if (settings.length > 0) await db.settings.bulkPut(settings);
    if (linkPreviews.length > 0) await db.linkPreviews.bulkPut(linkPreviews);
    if (blobsToRestore.length > 0) await db.fileBlobs.bulkPut(blobsToRestore);
  });

  return {
    projectsCount: finalProjects.length,
    documentsCount: finalProjects.reduce((sum, project) => sum + project.documents.length, 0),
    blobsCount: blobsToRestore.length,
  };
}

/**
 * Triggers a download for a blob. Uses native save dialog in Desktop app when available,
 * or falls back to anchor download in browser environments.
 */
export async function downloadFile(blob: Blob, fileName: string): Promise<void> {
  if (typeof window !== 'undefined' && window.mindgraphDesktop?.saveExportFile) {
    try {
      const arrayBuffer = await blob.arrayBuffer();
      const res = await window.mindgraphDesktop.saveExportFile(arrayBuffer, fileName);
      if (res.canceled) {
        return;
      }
      return;
    } catch (desktopErr) {
      console.warn('Native desktop save failed, falling back to browser download:', desktopErr);
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
