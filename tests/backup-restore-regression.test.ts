import { describe, it, expect, vi, beforeEach } from 'vitest';
import JSZip from 'jszip';
import {
  exportFullZipBackup,
  inspectZipBackup,
  restoreFullZipBackup,
} from '../src/features/export/services/zipBackup';
import { migrateProject, CURRENT_SCHEMA_VERSION } from '../src/features/projects/schema';
import { createDefaultProject } from '../src/features/projects/schema';
import { applySchemaSpec } from '../src/core/schemaSpec';
import { coreSaveSnapshot } from '../src/core/schemaOperations';
import { useDBDesignerStore } from '../src/features/dbdesigner/dbDesignerStore';
import { db } from '../src/shared/db';
import type { DBSchemaContent } from '../src/core/types';

function makeBaseContent(): DBSchemaContent {
  return {
    tables: [],
    relationships: [],
    areas: [],
    notes: [],
    dialect: 'postgresql',
    viewport: { x: 0, y: 0, zoom: 1 },
    snapshots: [],
  };
}

async function createBackupZip(projects: unknown[], documents: unknown[]): Promise<Blob> {
  const zip = new JSZip();
  zip.file(
    'manifest.json',
    JSON.stringify({
      appName: 'Mindgraph',
      version: 1,
      exportedAt: new Date().toISOString(),
      stats: {
        projects: projects.length,
        documents: documents.length,
        blobs: 0,
        settings: 0,
        linkPreviews: 0,
      },
    })
  );
  zip.file('projects.json', JSON.stringify(projects));
  zip.file('documents.json', JSON.stringify(documents));
  zip.file('recentProjects.json', JSON.stringify([]));
  zip.file('settings.json', JSON.stringify([]));
  zip.file('linkPreviews.json', JSON.stringify([]));
  zip.folder('blobs')?.file('manifest.json', JSON.stringify([]));
  return zip.generateAsync({ type: 'blob' });
}

describe('Backup Restore & Validation Regressions', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('coerces non-string defaultValue (boolean/number/null) and truncates long snapshot names during restore', async () => {
    const longSnapshotName = `agent: 2026-12-07T16:14:31.336Z ${'table_name_'.repeat(30)}`;
    expect(longSnapshotName.length).toBeGreaterThan(200);

    const doc = {
      id: 'doc-1',
      projectId: 'proj-1',
      title: 'Blog Schema',
      type: 'dbschema',
      createdAt: '2026-12-07T16:00:00.000Z',
      updatedAt: '2026-12-07T16:00:00.000Z',
      tags: [],
      content: {
        dialect: 'postgresql',
        viewport: { x: 0, y: 0, zoom: 1 },
        areas: [],
        notes: [],
        relationships: [],
        tables: [
          {
            id: 'tbl-1',
            name: 'users',
            position: { x: 0, y: 0 },
            columns: [
              { id: 'c1', name: 'id', type: 'uuid', isPrimaryKey: true },
              { id: 'c2', name: 'is_active', type: 'boolean', defaultValue: true },
              { id: 'c3', name: 'is_vip', type: 'boolean', defaultValue: false },
              { id: 'c4', name: 'attempts', type: 'integer', defaultValue: 0 },
              { id: 'c5', name: 'note', type: 'text', defaultValue: null },
            ],
          },
        ],
        snapshots: [
          {
            id: 'snap-1',
            name: longSnapshotName,
            timestamp: '2026-12-07T16:14:31.336Z',
            tables: [
              {
                id: 'tbl-1',
                name: 'users',
                position: { x: 0, y: 0 },
                columns: [
                  { id: 'c1', name: 'id', type: 'uuid', isPrimaryKey: true },
                  { id: 'c2', name: 'is_active', type: 'boolean', defaultValue: true },
                  { id: 'c3', name: 'attempts', type: 'integer', defaultValue: 5 },
                ],
              },
            ],
            relationships: [],
          },
        ],
      },
    };

    const project = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      id: 'proj-1',
      name: 'Blog & CMS Database',
      description: '',
      createdAt: '2026-12-07T16:00:00.000Z',
      updatedAt: '2026-12-07T16:00:00.000Z',
      settings: {
        defaultDialect: 'postgresql',
        namingConvention: 'snake_case',
        autosaveIntervalMs: 800,
      },
      documents: [doc],
    };

    const restoredProjects: any[] = [];
    vi.spyOn(db.projects, 'get').mockResolvedValue(undefined);
    vi.spyOn(db, 'transaction').mockImplementation((async (...args: any[]) => {
      const fn = args[args.length - 1];
      return fn();
    }) as any);
    vi.spyOn(db.projects, 'bulkPut').mockImplementation((async (items: any) => {
      restoredProjects.push(...items);
      return items[0]?.id;
    }) as any);
    vi.spyOn(db.recentProjects, 'bulkPut').mockResolvedValue('ok' as any);
    vi.spyOn(db.settings, 'bulkPut').mockResolvedValue('ok' as any);
    vi.spyOn(db.linkPreviews, 'bulkPut').mockResolvedValue('ok' as any);
    vi.spyOn(db.fileBlobs, 'bulkPut').mockResolvedValue('ok' as any);

    const zipBlob = await createBackupZip([project], [doc]);
    const res = await restoreFullZipBackup(zipBlob);

    expect(res).toEqual({ projectsCount: 1, documentsCount: 1, blobsCount: 0 });
    expect(restoredProjects).toHaveLength(1);

    const restoredDoc = restoredProjects[0].documents[0];
    const cols = restoredDoc.content.tables[0].columns;
    expect(cols[1].defaultValue).toBe('true');
    expect(cols[2].defaultValue).toBe('false');
    expect(cols[3].defaultValue).toBe('0');
    expect(cols[4].defaultValue).toBeUndefined();

    const snap = restoredDoc.content.snapshots[0];
    expect(snap.name.length).toBeLessThanOrEqual(200);
    expect(snap.name.endsWith('...')).toBe(true);
    expect(snap.tables[0].columns[1].defaultValue).toBe('true');
    expect(snap.tables[0].columns[2].defaultValue).toBe('5');
  });

  it('normalizes non-string default values in applySchemaSpec for inserted and updated columns', () => {
    const content = makeBaseContent();
    const first = applySchemaSpec(content, {
      tables: [
        {
          name: 'users',
          columns: [
            { name: 'id', type: 'uuid', primaryKey: true },
            { name: 'is_active', type: 'boolean', default: true as any },
            { name: 'retries', type: 'integer', default: 0 as any },
          ],
        },
      ],
    });

    const cols1 = first.content.tables[0].columns;
    expect(cols1.find((c) => c.name === 'is_active')?.defaultValue).toBe('true');
    expect(cols1.find((c) => c.name === 'retries')?.defaultValue).toBe('0');

    const second = applySchemaSpec(first.content, {
      tables: [
        {
          name: 'users',
          columns: [
            { name: 'is_active', type: 'boolean', default: false as any },
            { name: 'retries', type: 'integer', default: 3 as any },
          ],
        },
      ],
    });

    const cols2 = second.content.tables[0].columns;
    expect(cols2.find((c) => c.name === 'is_active')?.defaultValue).toBe('false');
    expect(cols2.find((c) => c.name === 'retries')?.defaultValue).toBe('3');
  });

  it('truncates long snapshot names in coreSaveSnapshot and applyBatchTransaction', () => {
    const longName = `agent: ${'very_long_table_name_'.repeat(20)}`;
    expect(longName.length).toBeGreaterThan(200);

    const coreRes = coreSaveSnapshot(makeBaseContent(), longName);
    expect(coreRes.result).not.toBeNull();
    expect(coreRes.result!.name.length).toBeLessThanOrEqual(200);
    expect(coreRes.result!.name.endsWith('...')).toBe(true);

    useDBDesignerStore.setState({
      tables: [],
      relationships: [],
      areas: [],
      notes: [],
      snapshots: [],
      past: [],
      future: [],
    });

    useDBDesignerStore.getState().applyBatchTransaction((c) => ({
      tables: c.tables,
      relationships: c.relationships,
      snapshotName: longName,
    }));

    const snaps = useDBDesignerStore.getState().snapshots;
    expect(snaps).toHaveLength(1);
    expect(snaps[0].name.length).toBeLessThanOrEqual(200);
    expect(snaps[0].name.endsWith('...')).toBe(true);
  });

  it('truncates long Zod validation error lists in migrateProject to stay readable', () => {
    const badTables = Array.from({ length: 25 }, (_, i) => ({
      id: `t-${i}`,
      name: '',
      position: { x: 0, y: 0 },
      columns: [],
    }));

    const badProject = {
      schemaVersion: 1,
      id: 'proj-bad',
      name: 'Bad',
      createdAt: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
      documents: [
        {
          id: 'doc-1',
          projectId: 'proj-bad',
          title: 'Schema',
          type: 'dbschema',
          createdAt: '2026-12-07T00:00:00.000Z',
          updatedAt: '2026-12-07T00:00:00.000Z',
          content: {
            tables: badTables,
            relationships: [],
          },
        },
      ],
    };

    expect(() => migrateProject(badProject)).toThrow(/\.\.\. and 5 more validation issue\(s\)\./);
  });

  it('exports only the selected project and its referenced blobs', async () => {
    const p1 = createDefaultProject('Project One', 'postgresql');
    (p1.documents[0].content as any).nodes[0].data.blobId = 'blob-1';

    const p2 = createDefaultProject('Project Two', 'mysql');
    (p2.documents[0].content as any).nodes[0].data.blobId = 'blob-2';

    vi.spyOn(db.projects, 'toArray').mockResolvedValue([p1, p2]);
    vi.spyOn(db.recentProjects, 'toArray').mockResolvedValue([]);
    vi.spyOn(db.settings, 'toArray').mockResolvedValue([{ key: 'app_settings', value: { defaultDialect: 'postgresql' } }]);
    vi.spyOn(db.linkPreviews, 'toArray').mockResolvedValue([
      { url: 'https://example.com', title: 'Example', domain: 'example.com', updatedAt: new Date().toISOString() },
    ]);
    vi.spyOn(db.fileBlobs, 'toArray').mockResolvedValue([
      { id: 'blob-1', name: 'a.txt', mimeType: 'text/plain', size: 1, data: new Blob(['a']), createdAt: new Date().toISOString() },
      { id: 'blob-2', name: 'b.txt', mimeType: 'text/plain', size: 1, data: new Blob(['b']), createdAt: new Date().toISOString() },
    ]);

    const zipBlob = await exportFullZipBackup({ projectIds: [p1.id] });
    const inspected = await inspectZipBackup(zipBlob);

    expect(inspected.projects).toHaveLength(1);
    expect(inspected.projects[0].id).toBe(p1.id);
    expect(inspected.blobsCount).toBe(1);
    expect(inspected.settingsCount).toBe(0);
    expect(inspected.linkPreviewsCount).toBe(0);
  });

  it('restores only the selected project and its referenced blobs without touching settings or other projects', async () => {
    const p1 = createDefaultProject('Project One', 'postgresql');
    (p1.documents[0].content as any).nodes[0].data.blobId = 'blob-1';

    const p2 = createDefaultProject('Project Two', 'mysql');
    (p2.documents[0].content as any).nodes[0].data.blobId = 'blob-2';

    const zip = new JSZip();
    zip.file(
      'manifest.json',
      JSON.stringify({ appName: 'Mindgraph', version: 1, exportedAt: new Date().toISOString() })
    );
    zip.file('projects.json', JSON.stringify([p1, p2]));
    zip.file('documents.json', JSON.stringify([...p1.documents, ...p2.documents]));
    zip.file('settings.json', JSON.stringify([{
      key: 'app_settings',
      value: {
        linkPreviewProviderUrl: 'https://api.microlink.io/?url=',
        disableThirdPartyPreviews: true,
        defaultDialect: 'sqlite',
        namingConvention: 'camelCase',
      },
    }]));
    zip.file('linkPreviews.json', JSON.stringify([
      { url: 'https://example.com', title: 'Ex', domain: 'example.com', updatedAt: new Date().toISOString() },
    ]));
    const blobs = zip.folder('blobs')!;
    blobs.file('manifest.json', JSON.stringify([
      { id: 'blob-1', name: 'a.txt', mimeType: 'text/plain', size: 1 },
      { id: 'blob-2', name: 'b.txt', mimeType: 'text/plain', size: 1 },
    ]));
    blobs.file('blob-1', 'a');
    blobs.file('blob-2', 'b');
    const zipBlob = await zip.generateAsync({ type: 'blob' });

    const writtenProjects: any[] = [];
    const writtenBlobs: any[] = [];
    const settingsSpy = vi.spyOn(db.settings, 'bulkPut').mockResolvedValue('ok' as any);
    const previewsSpy = vi.spyOn(db.linkPreviews, 'bulkPut').mockResolvedValue('ok' as any);
    vi.spyOn(db.projects, 'get').mockResolvedValue(undefined);
    vi.spyOn(db.projects, 'bulkPut').mockImplementation((async (items: any) => {
      writtenProjects.push(...items);
      return 'ok';
    }) as any);
    vi.spyOn(db.recentProjects, 'bulkPut').mockResolvedValue('ok' as any);
    vi.spyOn(db.fileBlobs, 'bulkPut').mockImplementation((async (items: any) => {
      writtenBlobs.push(...items);
      return 'ok';
    }) as any);
    vi.spyOn(db, 'transaction').mockImplementation((async (...args: any[]) => {
      return args[args.length - 1]();
    }) as any);

    const res = await restoreFullZipBackup(zipBlob, undefined, { projectIds: [p2.id] });

    expect(res).toEqual({ projectsCount: 1, documentsCount: 1, blobsCount: 1 });
    expect(writtenProjects.map((p) => p.id)).toEqual([p2.id]);
    expect(writtenBlobs.map((b) => b.id)).toEqual(['blob-2']);
    expect(settingsSpy).not.toHaveBeenCalled();
    expect(previewsSpy).not.toHaveBeenCalled();
  });

  it('prompts onConflict ONLY ONCE when multiple projects conflict during restore', async () => {
    const p1 = createDefaultProject('Proj A', 'postgresql');
    const p2 = createDefaultProject('Proj B', 'postgresql');
    const p3 = createDefaultProject('Proj C', 'postgresql');
    const pNew = createDefaultProject('Proj New', 'postgresql');

    const zipBlob = await createBackupZip(
      [p1, p2, p3, pNew],
      [...p1.documents, ...p2.documents, ...p3.documents, ...pNew.documents]
    );

    const existingMap = new Map([
      [p1.id, p1],
      [p2.id, p2],
      [p3.id, p3],
    ]);

    const writtenProjects: any[] = [];
    vi.spyOn(db.projects, 'get').mockImplementation((async (id: string) => existingMap.get(id)) as any);
    vi.spyOn(db.projects, 'bulkPut').mockImplementation((async (items: any) => {
      writtenProjects.push(...items);
      return 'ok';
    }) as any);
    vi.spyOn(db.recentProjects, 'bulkPut').mockResolvedValue('ok' as any);
    vi.spyOn(db.settings, 'bulkPut').mockResolvedValue('ok' as any);
    vi.spyOn(db.linkPreviews, 'bulkPut').mockResolvedValue('ok' as any);
    vi.spyOn(db.fileBlobs, 'bulkPut').mockResolvedValue('ok' as any);
    vi.spyOn(db, 'transaction').mockImplementation((async (...args: any[]) => {
      return args[args.length - 1]();
    }) as any);

    const onConflictSpy = vi.fn().mockResolvedValue('replace');

    const res = await restoreFullZipBackup(zipBlob, onConflictSpy);

    expect(onConflictSpy).toHaveBeenCalledTimes(1);
    expect(onConflictSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        conflictCount: 3,
        conflicts: expect.arrayContaining([
          expect.objectContaining({ projectId: p1.id }),
          expect.objectContaining({ projectId: p2.id }),
          expect.objectContaining({ projectId: p3.id }),
        ]),
      })
    );
    expect(res.projectsCount).toBe(4);
    expect(writtenProjects).toHaveLength(4);

    // Also test keep-local skips all 3 conflicting projects while restoring the new one
    writtenProjects.length = 0;
    onConflictSpy.mockClear();
    onConflictSpy.mockResolvedValue('keep-local');
    const resKeep = await restoreFullZipBackup(zipBlob, onConflictSpy);
    expect(onConflictSpy).toHaveBeenCalledTimes(1);
    expect(resKeep.projectsCount).toBe(1);
    expect(writtenProjects.map((p) => p.id)).toEqual([pNew.id]);
  });
});
