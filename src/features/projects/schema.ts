import { z } from 'zod';
import type {
  Project,
  Document,
  SQLDialect,
  NamingConvention,
  MindTreeContent,
  DBSchemaContent,
} from './types';

export const CURRENT_SCHEMA_VERSION = 1;

export const SQLDialectSchema = z.enum([
  'postgresql',
  'mysql',
  'mariadb',
  'sqlite',
  'sqlserver',
  'oracle',
]);

export const NamingConventionSchema = z.enum([
  'snake_case',
  'camelCase',
  'PascalCase',
]);

export const FKActionSchema = z.enum([
  'CASCADE',
  'SET NULL',
  'SET DEFAULT',
  'RESTRICT',
  'NO ACTION',
]);

export const GuidelinesNameCaseSchema = z.enum([
  'snake_case',
  'camelCase',
  'PascalCase',
  'kebab-case',
]);

export const GuidelinesTableNamingSchema = z.enum([
  'plural',
  'singular',
]);

export const AIGuidelinesConventionsSchema = z.object({
  dialect: SQLDialectSchema.optional(),
  nameCase: GuidelinesNameCaseSchema.optional(),
  tableNaming: GuidelinesTableNamingSchema.optional(),
  primaryKey: z
    .object({
      name: z.string().min(1).max(100),
      type: z.string().min(1).max(100),
      autoIncrement: z.boolean().optional(),
    })
    .optional(),
  foreignKeyPattern: z.string().max(100).optional(),
  timestamps: z.boolean().optional(),
  softDelete: z.boolean().optional(),
  defaultOnDelete: FKActionSchema.optional(),
  defaultOnUpdate: FKActionSchema.optional(),
  requireComments: z.boolean().optional(),
  preferredTypes: z.record(z.string().max(50), z.string().max(100)).optional(),
  junctionTableNaming: z.string().max(100).optional(),
  rules: z.array(z.string().max(500)).max(50).optional(),
});

export const AIGuidelinesSchema = z.object({
  brief: z.string().max(20_000).optional(),
  conventions: AIGuidelinesConventionsSchema.optional(),
  updatedAt: z.string().optional(),
});

export const ProjectSettingsSchema = z.object({
  defaultDialect: SQLDialectSchema.default('postgresql'),
  namingConvention: NamingConventionSchema.default('snake_case'),
  autosaveIntervalMs: z.number().int().min(100).max(60_000).default(800),
  aiGuidelines: AIGuidelinesSchema.optional(),
});

export const ViewportSchema = z.object({
  x: z.number().default(0),
  y: z.number().default(0),
  zoom: z.number().default(1),
});

export const MindTreeNodeDataSchema = z.object({
  label: z.string().max(5000).default('New Node'),
  notes: z.string().max(200_000).optional(),
  tags: z.array(z.string().max(200)).max(100).optional(),
  shape: z.enum(['rounded', 'pill', 'rectangle', 'circle', 'cloud', 'hexagon']).optional(),
  color: z.string().max(100).optional(),
  fill: z.string().max(100).optional(),
  textColor: z.string().max(100).optional(),
  fontSize: z.number().min(6).max(96).optional(),
  icon: z.string().max(50).optional(),
  isCollapsed: z.boolean().optional(),
  isLocked: z.boolean().optional(),
  parentId: z.string().nullable().optional(),
  blobId: z.string().max(200).optional(),
}).passthrough();

export const MindTreeNodeSchema = z.object({
  id: z.string(),
  type: z.string().default('text'),
  position: z.object({
    x: z.number(),
    y: z.number(),
  }),
  data: MindTreeNodeDataSchema.default({ label: 'New Node' }),
  width: z.number().optional(),
  height: z.number().optional(),
  style: z.record(z.string(), z.unknown()).optional(),
});

export const MindTreeEdgeSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  label: z.string().optional(),
  style: z.record(z.string(), z.unknown()).optional(),
  type: z.string().optional(),
  animated: z.boolean().optional(),
});

export const MindTreeContentSchema = z.object({
  nodes: z.array(MindTreeNodeSchema).max(20_000).default([]),
  edges: z.array(MindTreeEdgeSchema).max(50_000).default([]),
  viewport: ViewportSchema.default({ x: 0, y: 0, zoom: 1 }),
  rootNodeId: z.string().nullable().default(null),
  layoutMode: z.enum(['freeform', 'right', 'left', 'both', 'topdown', 'radial']).default('freeform'),
});

export const DBColumnSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  isPrimaryKey: z.boolean().optional(),
  isForeignKey: z.boolean().optional(),
  isUnique: z.boolean().optional(),
  isNullable: z.boolean().optional(),
  isAutoIncrement: z.boolean().optional(),
  defaultValue: z.string().optional(),
  comment: z.string().optional(),
  checkConstraint: z.string().optional(),
});

export const DBIndexSchema = z.object({
  id: z.string(),
  name: z.string(),
  columns: z.array(z.string()),
  isUnique: z.boolean().optional(),
  type: z.enum(['btree', 'hash', 'gin', 'gist', 'fulltext']).optional(),
});

export const DBUniqueConstraintSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  columns: z.array(z.string()).min(1),
});

export const DBCheckConstraintSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  expression: z.string().min(1),
});

export const DBTableSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(200),
  comment: z.string().optional(),
  color: z.string().optional(),
  position: z.object({
    x: z.number(),
    y: z.number(),
  }),
  columns: z.array(DBColumnSchema).max(1000).default([]),
  indexes: z.array(DBIndexSchema).max(200).optional(),
  tags: z.array(z.string()).optional(),
  schema: z.string().optional(),
  primaryKey: z.array(z.string()).optional(),
  uniqueConstraints: z.array(DBUniqueConstraintSchema).max(200).optional(),
  checkConstraints: z.array(DBCheckConstraintSchema).max(200).optional(),
});

export const DBRelationshipSchema = z.object({
  id: z.string(),
  sourceTableId: z.string(),
  sourceColumnId: z.string(),
  targetTableId: z.string(),
  targetColumnId: z.string(),
  cardinality: z.enum(['one-to-one', 'one-to-many', 'many-to-many']),
  onUpdate: FKActionSchema.optional(),
  onDelete: FKActionSchema.optional(),
  notation: z.enum(['crows-foot', 'idef1x', 'chen', 'uml']).optional(),
});

export const DBAreaSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  position: z.object({
    x: z.number(),
    y: z.number(),
  }),
  width: z.number(),
  height: z.number(),
});

export const DBNoteSchema = z.object({
  id: z.string(),
  content: z.string(),
  position: z.object({
    x: z.number(),
    y: z.number(),
  }),
  color: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
});

export const DBSchemaSnapshotSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(200),
  timestamp: z.string(),
  tables: z.array(DBTableSchema).max(500),
  relationships: z.array(DBRelationshipSchema).max(2000),
});

export const DBSchemaContentSchema = z.object({
  tables: z.array(DBTableSchema).max(500).default([]),
  relationships: z.array(DBRelationshipSchema).max(2000).default([]),
  areas: z.array(DBAreaSchema).max(500).default([]),
  notes: z.array(DBNoteSchema).max(500).default([]),
  dialect: SQLDialectSchema.default('postgresql'),
  viewport: ViewportSchema.default({ x: 0, y: 0, zoom: 1 }),
  snapshots: z.array(DBSchemaSnapshotSchema).max(100).optional(),
});

const DocumentBaseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string().min(1).max(500),
  createdAt: z.string(),
  updatedAt: z.string(),
  tags: z.array(z.string().max(100)).max(100).default([]),
});

const MindTreeDocumentSchema = DocumentBaseSchema.extend({
  type: z.literal('mindtree'),
  content: MindTreeContentSchema,
});

const DBSchemaDocumentSchema = DocumentBaseSchema.extend({
  type: z.literal('dbschema'),
  content: DBSchemaContentSchema,
});

/**
 * The document type is the discriminator. Using a plain union here is unsafe:
 * MindTreeContentSchema has defaults for nodes/edges, so it also matches DB
 * documents and silently drops their `tables` field.
 */
export const DocumentSchema = z.discriminatedUnion('type', [
  MindTreeDocumentSchema,
  DBSchemaDocumentSchema,
]);

export const EmbeddedBlobSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().max(500),
  mimeType: z.string().max(200),
  size: z.number().nonnegative(),
  // ~100 MB base64 ceiling (roughly 75 MB binary) to avoid unbounded memory use.
  base64: z.string().max(140_000_000),
  createdAt: z.string().optional(),
});

export const ProjectSchema = z.object({
  schemaVersion: z.number().int().min(1),
  id: z.string(),
  name: z.string().min(1),
  description: z.string().default(''),
  createdAt: z.string(),
  updatedAt: z.string(),
  settings: ProjectSettingsSchema.default({
    defaultDialect: 'postgresql',
    namingConvention: 'snake_case',
    autosaveIntervalMs: 800,
  }),
  documents: z.array(DocumentSchema).max(200).default([]),
  blobs: z.record(z.string(), EmbeddedBlobSchema).optional(),
}).superRefine((project, ctx) => {
  const documentIds = new Set<string>();
  for (const [index, doc] of project.documents.entries()) {
    if (documentIds.has(doc.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['documents', index, 'id'],
        message: `Duplicate document id: ${doc.id}`,
      });
    }
    documentIds.add(doc.id);

    if (doc.projectId !== project.id) {
      ctx.addIssue({
        code: 'custom',
        path: ['documents', index, 'projectId'],
        message: `Document ${doc.id} belongs to project ${doc.projectId}, not ${project.id}`,
      });
    }
  }
});

/**
 * Validates and migrates raw JSON data to the current project schema version.
 */
export function migrateProject(rawData: unknown, warningsOut?: string[]): Project {
  if (typeof rawData !== 'object' || rawData === null) {
    throw new Error('Invalid project file: expected a JSON object');
  }

  const record = rawData as Record<string, unknown>;
  const version = typeof record.schemaVersion === 'number' ? record.schemaVersion : 0;

  if (version > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Project version (${version}) is newer than supported by this app (${CURRENT_SCHEMA_VERSION}). Please update the app.`
    );
  }

  // Handle migration steps here if version < CURRENT_SCHEMA_VERSION
  let migrated: Record<string, unknown> = { ...record };

  if (version === 0) {
    // Migration from legacy / unversioned format
    migrated = {
      ...migrated,
      schemaVersion: 1,
      name: typeof migrated.name === 'string' ? migrated.name : 'Untitled Project',
      description: typeof migrated.description === 'string' ? migrated.description : '',
      createdAt: typeof migrated.createdAt === 'string' ? migrated.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      settings: migrated.settings ?? {
        defaultDialect: 'postgresql',
        namingConvention: 'snake_case',
        autosaveIntervalMs: 800,
      },
      documents: Array.isArray(migrated.documents) ? migrated.documents : [],
    };
  }

  // Repair projectId drift from older exporters instead of rejecting otherwise
  // healthy user data. Project membership is authoritative from the project id.
  if (typeof migrated.id === 'string' && Array.isArray(migrated.documents)) {
    const projectId = migrated.id;
    migrated.documents = migrated.documents.map((doc) => {
      if (!doc || typeof doc !== 'object') return doc;
      return { ...(doc as Record<string, unknown>), projectId };
    });
  }

  // Keep settings.defaultDialect and settings.namingConvention consistent with aiGuidelines
  if (migrated.settings && typeof migrated.settings === 'object') {
    const s = { ...(migrated.settings as Record<string, unknown>) };
    if (s.aiGuidelines && typeof s.aiGuidelines === 'object') {
      const g = { ...(s.aiGuidelines as Record<string, unknown>) };
      if (g.conventions && typeof g.conventions === 'object') {
        const c = { ...(g.conventions as Record<string, unknown>) };
        if (typeof c.dialect === 'string' && SQLDialectSchema.safeParse(c.dialect).success) {
          s.defaultDialect = c.dialect;
        } else if (typeof s.defaultDialect === 'string' && !c.dialect && SQLDialectSchema.safeParse(s.defaultDialect).success) {
          c.dialect = s.defaultDialect;
        }
        if (
          typeof c.nameCase === 'string' &&
          NamingConventionSchema.safeParse(c.nameCase).success
        ) {
          s.namingConvention = c.nameCase;
        } else if (typeof s.namingConvention === 'string' && !c.nameCase && NamingConventionSchema.safeParse(s.namingConvention).success) {
          c.nameCase = s.namingConvention;
        }
        g.conventions = c;
      }
      s.aiGuidelines = g;
    }
    migrated.settings = s;
  }

  // Self-healing repair for dangling database references (D3 defect repair)
  if (Array.isArray(migrated.documents)) {
    migrated.documents = migrated.documents.map((doc) => {
      if (!doc || typeof doc !== 'object') return doc;
      const docObj = doc as Record<string, unknown>;
      if (!docObj.content || typeof docObj.content !== 'object') return doc;
      const content = { ...(docObj.content as Record<string, unknown>) };

      const normalizeTableColumns = (tableRaw: unknown, contextLabel: string): unknown => {
        if (!tableRaw || typeof tableRaw !== 'object') return tableRaw;
        const table = { ...(tableRaw as Record<string, unknown>) };
        const tableName = typeof table.name === 'string' ? table.name : 'unnamed';
        if (Array.isArray(table.columns)) {
          let coercedCount = 0;
          table.columns = table.columns.map((colRaw) => {
            if (!colRaw || typeof colRaw !== 'object') return colRaw;
            const col = { ...(colRaw as Record<string, unknown>) };
            if (col.defaultValue !== undefined && col.defaultValue !== null && typeof col.defaultValue !== 'string') {
              col.defaultValue = String(col.defaultValue);
              coercedCount++;
            } else if (col.defaultValue === null) {
              delete col.defaultValue;
              coercedCount++;
            }
            return col;
          });
          if (coercedCount > 0) {
            warningsOut?.push(
              `Repaired ${contextLabel} table "${tableName}": converted ${coercedCount} non-string defaultValue(s) to string.`
            );
          }
        }
        return table;
      };

      if (Array.isArray(content.tables)) {
        const tableIds = new Set<string>();
        const columnIdsByTable = new Map<string, Set<string>>();

        content.tables = content.tables.map((tableRaw) => {
          const normalizedRaw = normalizeTableColumns(tableRaw, 'schema');
          if (!normalizedRaw || typeof normalizedRaw !== 'object') return normalizedRaw;
          const table = { ...(normalizedRaw as Record<string, unknown>) };
          const tableId = typeof table.id === 'string' ? table.id : '';
          const tableName = typeof table.name === 'string' ? table.name : 'unnamed';
          tableIds.add(tableId);

          const columns = Array.isArray(table.columns) ? table.columns : [];
          const colNames = new Set(
            columns
              .filter((c) => c && typeof c === 'object' && typeof (c as Record<string, unknown>).name === 'string')
              .map((c) => (c as Record<string, unknown>).name as string)
          );
          const colIds = new Set(
            columns
              .filter((c) => c && typeof c === 'object' && typeof (c as Record<string, unknown>).id === 'string')
              .map((c) => (c as Record<string, unknown>).id as string)
          );
          columnIdsByTable.set(tableId, colIds);

          // 1. Primary key self-healing
          if (Array.isArray(table.primaryKey)) {
            table.primaryKey = table.primaryKey.filter((pkCol) => {
              if (typeof pkCol !== 'string') return false;
              const exists = colNames.has(pkCol);
              if (!exists) {
                warningsOut?.push(`Repaired table "${tableName}": removed missing primary key column "${pkCol}".`);
              }
              return exists;
            });
          }

          // 2. Indexes self-healing
          if (Array.isArray(table.indexes)) {
            table.indexes = table.indexes
              .map((idxRaw) => {
                if (!idxRaw || typeof idxRaw !== 'object') return idxRaw;
                const idx = { ...(idxRaw as Record<string, unknown>) };
                const idxName = typeof idx.name === 'string' ? idx.name : 'index';
                const idxCols = Array.isArray(idx.columns) ? idx.columns : [];
                const validCols = idxCols.filter((colName) => {
                  if (typeof colName !== 'string') return false;
                  const exists = colNames.has(colName);
                  if (!exists) {
                    warningsOut?.push(`Repaired index "${idxName}": removed missing column "${colName}".`);
                  }
                  return exists;
                });
                if (validCols.length === 0) {
                  warningsOut?.push(`Repaired table "${tableName}": dropped index "${idxName}" because all its columns were missing.`);
                  return null;
                }
                idx.columns = validCols;
                return idx;
              })
              .filter(Boolean);
          }

          // 3. Unique constraints self-healing
          if (Array.isArray(table.uniqueConstraints)) {
            table.uniqueConstraints = table.uniqueConstraints
              .map((uRaw) => {
                if (!uRaw || typeof uRaw !== 'object') return uRaw;
                const u = { ...(uRaw as Record<string, unknown>) };
                const uName = typeof u.name === 'string' ? u.name : 'unique';
                const uCols = Array.isArray(u.columns) ? u.columns : [];
                const validCols = uCols.filter((colName) => {
                  if (typeof colName !== 'string') return false;
                  const exists = colNames.has(colName);
                  if (!exists) {
                    warningsOut?.push(`Repaired unique constraint "${uName}": removed missing column "${colName}".`);
                  }
                  return exists;
                });
                if (validCols.length === 0) {
                  warningsOut?.push(`Repaired table "${tableName}": dropped unique constraint "${uName}" because all its columns were missing.`);
                  return null;
                }
                u.columns = validCols;
                return u;
              })
              .filter(Boolean);
          }

          return table;
        });

        // 4. Relationships self-healing
        if (Array.isArray(content.relationships)) {
          content.relationships = content.relationships.filter((relRaw) => {
            if (!relRaw || typeof relRaw !== 'object') return true;
            const rel = relRaw as Record<string, unknown>;
            const srcTbl = String(rel.sourceTableId || '');
            const tgtTbl = String(rel.targetTableId || '');
            const srcCol = String(rel.sourceColumnId || '');
            const tgtCol = String(rel.targetColumnId || '');

            if (!tableIds.has(srcTbl) || !tableIds.has(tgtTbl)) {
              warningsOut?.push(`Repaired schema: dropped relationship "${rel.id}" referencing missing table.`);
              return false;
            }
            if (!columnIdsByTable.get(srcTbl)?.has(srcCol) || !columnIdsByTable.get(tgtTbl)?.has(tgtCol)) {
              warningsOut?.push(`Repaired schema: dropped relationship "${rel.id}" referencing missing column.`);
              return false;
            }
            return true;
          });
        }

        // 5. Snapshots self-healing (non-string defaultValue + >200 char snapshot names)
        if (Array.isArray(content.snapshots)) {
          content.snapshots = content.snapshots.map((snapRaw) => {
            if (!snapRaw || typeof snapRaw !== 'object') return snapRaw;
            const snap = { ...(snapRaw as Record<string, unknown>) };
            if (typeof snap.name === 'string' && snap.name.length > 200) {
              snap.name = `${snap.name.slice(0, 197)}...`;
              warningsOut?.push('Repaired snapshot: truncated name exceeding 200 characters.');
            }
            if (Array.isArray(snap.tables)) {
              snap.tables = snap.tables.map((t) => normalizeTableColumns(t, 'snapshot'));
            }
            return snap;
          });
        }

        return { ...docObj, content };
      }
      return doc;
    });
  }

  // Parse and validate strictly against the Zod schema
  const parsed = ProjectSchema.safeParse(migrated);
  if (!parsed.success) {
    const maxIssues = 20;
    const displayedIssues = parsed.error.issues
      .slice(0, maxIssues)
      .map((i) => `[${i.path.join('.')}] ${i.message}`);
    const remaining = parsed.error.issues.length - maxIssues;
    if (remaining > 0) {
      displayedIssues.push(`... and ${remaining} more validation issue(s).`);
    }
    throw new Error(`Project validation failed:\n${displayedIssues.join('\n')}`);
  }

  const integrityIssues = validateProjectIntegrity(parsed.data as Project);
  if (integrityIssues.length > 0) {
    throw new Error(`Project integrity check failed: ${integrityIssues.join('; ')}`);
  }

  return parsed.data as Project;
}

/**
 * Validates graph and relational invariants that Zod cannot express easily.
 * Returning a list (instead of throwing) keeps this reusable by import/restore UIs.
 */
export function validateProjectIntegrity(project: Project): string[] {
  const issues: string[] = [];
  const documentIds = new Set<string>();

  for (const doc of project.documents) {
    if (documentIds.has(doc.id)) {
      issues.push(`duplicate document id "${doc.id}"`);
      continue;
    }
    documentIds.add(doc.id);

    if (doc.type === 'mindtree') {
      const content = doc.content as MindTreeContent;
      const nodeIds = new Set<string>();
      const edgeIds = new Set<string>();
      const parentByNode = new Map<string, string>();

      for (const node of content.nodes) {
        if (nodeIds.has(node.id)) {
          issues.push(`document "${doc.title}" has duplicate node id "${node.id}"`);
        }
        nodeIds.add(node.id);
      }

      for (const edge of content.edges) {
        if (edgeIds.has(edge.id)) {
          issues.push(`document "${doc.title}" has duplicate edge id "${edge.id}"`);
        }
        edgeIds.add(edge.id);

        if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
          issues.push(
            `document "${doc.title}" edge "${edge.id}" references a missing node`
          );
          continue;
        }
        if (edge.type === 'crosslink') continue;
        if (edge.source === edge.target) {
          issues.push(`document "${doc.title}" has a self-referencing hierarchy edge "${edge.id}"`);
          continue;
        }
        // Multiple hierarchy edges are tolerated for compatibility with files
        // created by the old copy/paste bug. buildHierarchy deterministically
        // picks the first parent; cycles are still rejected below.
        if (!parentByNode.has(edge.target)) {
          parentByNode.set(edge.target, edge.source);
        }
      }

      for (const node of content.nodes) {
        const parentId = node.data?.parentId;
        if (typeof parentId === 'string' && parentId) {
          if (!nodeIds.has(parentId)) {
            issues.push(
              `document "${doc.title}" node "${node.id}" has a missing parent "${parentId}"`
            );
          } else if (!parentByNode.has(node.id)) {
            parentByNode.set(node.id, parentId);
          }
        }
      }

      for (const node of content.nodes) {
        const seen = new Set<string>();
        let current: string | undefined = node.id;
        while (current) {
          if (seen.has(current)) {
            issues.push(`document "${doc.title}" has a parent cycle involving "${node.id}"`);
            break;
          }
          seen.add(current);
          current = parentByNode.get(current);
        }
      }

      if (content.rootNodeId && !nodeIds.has(content.rootNodeId)) {
        issues.push(`document "${doc.title}" rootNodeId points to a missing node`);
      }
    } else {
      const content = doc.content as DBSchemaContent;
      const tableIds = new Set<string>();
      const columnIdsByTable = new Map<string, Set<string>>();

      for (const table of content.tables) {
        if (tableIds.has(table.id)) {
          issues.push(`document "${doc.title}" has duplicate table id "${table.id}"`);
        }
        tableIds.add(table.id);
        const columnIds = new Set<string>();
        for (const column of table.columns) {
          if (columnIds.has(column.id)) {
            issues.push(`table "${table.name}" has duplicate column id "${column.id}"`);
          }
          columnIds.add(column.id);
        }
        columnIdsByTable.set(table.id, columnIds);

        const columnNames = new Set(table.columns.map((c) => c.name));
        for (const pkColumn of table.primaryKey || []) {
          if (!columnNames.has(pkColumn)) {
            issues.push(`table "${table.name}" primary key references missing column "${pkColumn}"`);
          }
        }
        for (const idx of table.indexes || []) {
          for (const col of idx.columns) {
            if (!columnNames.has(col)) {
              issues.push(`index "${idx.name}" references missing column "${col}"`);
            }
          }
        }
      }

      for (const rel of content.relationships) {
        if (!tableIds.has(rel.sourceTableId) || !tableIds.has(rel.targetTableId)) {
          issues.push(`relationship "${rel.id}" references a missing table`);
          continue;
        }
        if (!columnIdsByTable.get(rel.sourceTableId)?.has(rel.sourceColumnId)) {
          issues.push(`relationship "${rel.id}" source column does not belong to its table`);
        }
        if (!columnIdsByTable.get(rel.targetTableId)?.has(rel.targetColumnId)) {
          issues.push(`relationship "${rel.id}" target column does not belong to its table`);
        }
      }
    }
  }

  return issues;
}

/**
 * Creates a brand new empty Mind Tree content object
 */
export function createEmptyMindTreeContent(): MindTreeContent {
  const rootId = 'root-node';
  return {
    nodes: [
      {
        id: rootId,
        type: 'text',
        position: { x: 0, y: 0 },
        data: {
          label: 'Central Idea',
          shape: 'pill',
          fill: '#6366f1',
          textColor: '#ffffff',
          fontSize: 16,
        },
      },
    ],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    rootNodeId: rootId,
    layoutMode: 'freeform',
  };
}

/**
 * Creates a brand new empty DB Schema content object
 */
export function createEmptyDBSchemaContent(dialect: SQLDialect = 'postgresql'): DBSchemaContent {
  return {
    tables: [],
    relationships: [],
    areas: [],
    notes: [],
    dialect,
    viewport: { x: 0, y: 0, zoom: 1 },
    snapshots: [],
  };
}

/**
 * Creates a default starter document
 */
export function createDefaultDocument(
  projectId: string,
  title: string,
  type: 'mindtree' | 'dbschema',
  dialect: SQLDialect = 'postgresql'
): Document {
  const now = new Date().toISOString();
  return {
    id: `doc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    projectId,
    title,
    type,
    createdAt: now,
    updatedAt: now,
    tags: [],
    content: type === 'mindtree' ? createEmptyMindTreeContent() : createEmptyDBSchemaContent(dialect),
  };
}

/**
 * Creates a default project
 */
export function createDefaultProject(
  name: string = 'My Workspace',
  dialect: SQLDialect = 'postgresql',
  namingConvention: NamingConvention = 'snake_case'
): Project {
  const now = new Date().toISOString();
  const projectId = `proj-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const starterDoc = createDefaultDocument(projectId, 'Mind Map 1', 'mindtree');

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: projectId,
    name,
    description: '',
    createdAt: now,
    updatedAt: now,
    settings: {
      defaultDialect: dialect,
      namingConvention,
      autosaveIntervalMs: 800,
    },
    documents: [starterDoc],
  };
}
