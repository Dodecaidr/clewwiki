import { isNull, sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

/**
 * Account roles inside a workspace. Agent tokens are not users and carry
 * their own scope list instead of a membership role.
 */
export const membershipRole = pgEnum('membership_role', ['admin', 'editor', 'viewer']);

/** Who performed an audited action. */
export const actorType = pgEnum('actor_type', ['user', 'agent']);

/**
 * The two linked document types. A page is written either for a person or for
 * an agent; the pair is joined through `pages.linked_page_id`.
 */
export const pageKind = pgEnum('page_kind', ['technical', 'human']);

/**
 * Why an active claim stopped being active. `released` is the holder letting
 * go, `expired` is the TTL running out, `forced` is an administrator taking it
 * away — the three are kept apart because they mean different things when the
 * audit log is read back.
 */
export const claimReleaseReason = pgEnum('claim_release_reason', [
  'released',
  'expired',
  'forced',
]);

/**
 * How an anchor stood at its last check.
 *
 * Four values rather than one boolean, because the three failure modes ask
 * different things of a reader: `stale` is a diff to read, `moved-renamed` is a
 * re-anchor, and `lost` is a decision about whether the documentation still
 * describes anything.
 */
export const anchorState = pgEnum('anchor_state', ['fresh', 'stale', 'moved-renamed', 'lost']);

/** Where an import's content came from. */
export const importSource = pgEnum('import_source', ['confluence', 'notion', 'markdown', 'pdf']);

/**
 * How far an import has got.
 *
 * `needs_review` is the state that matters: parsing has finished, the items are
 * staged, and nothing has been written to `pages`. Every import stops there and
 * waits for a person, whichever source it came from.
 */
export const importStatus = pgEnum('import_status', [
  'pending',
  'running',
  'needs_review',
  'applied',
  'failed',
  'cancelled',
]);

/** What a reviewer decided about one staged item. */
export const importDecision = pgEnum('import_decision', ['create', 'skip', 'overwrite']);

/**
 * Where a discussion stands.
 *
 * Two values and no third, because the thread itself is not meant to be
 * archived: it is `open` while people and agents are still talking, `resolved`
 * once the outcome has been written down, and after that it is deleted. What
 * survives is the decision page, which is an ordinary page.
 */
export const discussionStatus = pgEnum('discussion_status', ['open', 'resolved']);

/**
 * What a person decided about the changes an agent made to a page.
 *
 * Two values and no `rejected`: a review happens after the write, so there is
 * nothing to reject — the content is already the page. It is either left as it
 * is, or the page is put back to what it was.
 */
export const reviewDecision = pgEnum('review_decision', ['accepted', 'reverted']);

/** PostgreSQL `bytea`, as the bytes it is. */
const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
  toDriver(value) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  },
  fromDriver(value) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  },
});

/**
 * PostgreSQL `tsvector`. Drizzle has no built-in mapping for it, and the
 * column is never read back into TypeScript — it exists for the index and for
 * the ranking expression — so the driver type is a plain string.
 */
const tsvector = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'tsvector';
  },
});

/**
 * Per-workspace knobs that are policy rather than structure.
 *
 * They live in one JSON column instead of a settings table: every one of them
 * is read as a whole with the workspace row, none is queried on its own, and a
 * new knob must not be a migration. A value that ever needs an index or a
 * foreign key graduates to a column of its own.
 *
 * The source repository used to live here too. It moved to the space in
 * migration `0004_spaces`, because each project has its own code; the
 * migration copies the value onto the space it creates and removes it from the
 * workspace, and nothing reads it here any more.
 */
export interface WorkspaceSettings {
  /**
   * Default lease length for a claim, in seconds. Absent means the server
   * default (10 minutes); a caller may still ask for a shorter or longer TTL
   * within the bounds the claim service enforces.
   */
  claim_ttl_seconds?: number;
  /**
   * Whether people may ask to join from the sign-in page. `approval` opens
   * the request form; every request waits for an administrator. Absent or
   * `off` means joining is by invitation only.
   */
  registration?: 'off' | 'approval';
  /** Members who sign in with a password must have a second step. */
  require_two_step?: boolean;
  /** Issue trackers whose keys are linked in pages and whose issues agents can read. */
  trackers?: TrackerSettings[];
}

/**
 * One issue tracker an organization works with. The token is never stored:
 * `token_env` names the environment variable that holds it, in the
 * `CLEWWIKI_TRACKER_TOKEN_*` namespace, as a repository's does.
 */
export interface TrackerSettings {
  id: string;
  kind: 'youtrack' | 'jira' | 'other';
  name: string;
  /** `https://` address of the tracker, without a trailing slash. */
  base_url: string;
  /** Project key prefixes whose `KEY-123` references are this tracker's. */
  projects: string[];
  /** For `other`: the issue address with `{key}`, `{project}` and `{number}` in it. */
  url_template?: string;
  token_env?: string;
}

/**
 * Per-space knobs, kept as JSON for the same reason as the workspace's: read
 * with the row, queried on their own by nothing.
 */
export interface SpaceSettings {
  /** The source repository this space's anchors are checked against. */
  repository?: RepositorySettings;
  /**
   * How long an open discussion may sit without activity before it is closed
   * automatically, in days. Absent means the server default (14).
   */
  discussion_idle_days?: number;
  /**
   * How long a resolved discussion — and its messages — are kept after it was
   * resolved, in days. Absent means the server default (7). The decision page
   * a resolution produced is a page and is never touched by this.
   */
  discussion_retention_days?: number;
  /**
   * The page decision pages are created under. Absent until the first
   * resolution, which creates `/decisions` in the space and records it here.
   */
  decisions_page_id?: string | null;
}

/**
 * Where the code an anchor points at lives.
 *
 * `auth_token_env` names an environment variable, never a token: a credential
 * written into a settings row would be readable by anything that can read the
 * space, would survive in database backups, and would have to be redacted
 * from every API response that carries settings. The operator sets the variable
 * on the process; the application only ever learns its name.
 */
export interface RepositorySettings {
  /** `https://…`, `ssh://…` or `file://…` for a local or test repository. */
  url: string;
  /** The ref checked by default: a branch name, a tag, or a commit. */
  default_ref: string;
  /** Name of the environment variable holding the access token, if any. */
  auth_token_env?: string;
}

/**
 * Workspaces. v1 seeds exactly one row during first-run setup, but every
 * handler still checks workspace membership explicitly so that adding more
 * rows later is not a refactor.
 */
export const workspaces = pgTable('workspaces', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  settings: jsonb('settings').$type<WorkspaceSettings>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/* Authentication tables owned by better-auth                          */
/* ------------------------------------------------------------------ */

export const users = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  /** Signing in with the password asks for a second step; see `twoFactors`. */
  twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
});

export const accounts = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const verifications = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The authenticator of an account. The secret and the backup codes are
 * encrypted with `BETTER_AUTH_SECRET`, so a copy of the database alone is not
 * the second step — and a changed secret makes them unreadable.
 */
export const twoFactors = pgTable(
  'two_factor',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    secret: text('secret').notNull(),
    backupCodes: text('backup_codes').notNull(),
    /** False from the moment the QR code is shown until a code from the app is typed in. */
    verified: boolean('verified').notNull().default(false),
    failedVerificationCount: integer('failed_verification_count').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
  },
  (table) => [uniqueIndex('two_factor_user_key').on(table.userId)],
);

/* ------------------------------------------------------------------ */
/* Application tables                                                  */
/* ------------------------------------------------------------------ */

/**
 * A role an organization named for itself. It starts from one of the two that
 * are not administrators and moves single permissions; what it cannot do is
 * give anybody the running of the organization. The permissions are copied into
 * every membership that holds the role, so that a check reads one row, and are
 * copied again whenever the role changes.
 */
export const customRoles = pgTable(
  'custom_roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    base: membershipRole('base').$type<'editor' | 'viewer'>().notNull(),
    canComment: boolean('can_comment').notNull(),
    canDelete: boolean('can_delete').notNull(),
    canCreateSpaces: boolean('can_create_spaces').notNull(),
    canConnectAgents: boolean('can_connect_agents').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('custom_roles_workspace_name_key').on(table.workspaceId, sql`lower(${table.name})`),
    check('custom_roles_base_not_admin', sql`${table.base} <> 'admin'`),
  ],
);

/** Binds a human account to a workspace with a role. */
export const memberships = pgTable(
  'memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: membershipRole('role').notNull(),
    /**
     * Two things an administrator can let one person do without making them an
     * administrator. Both are off until somebody turns them on, and neither
     * means anything for a viewer creating spaces: a viewer writes nowhere.
     */
    canCreateSpaces: boolean('can_create_spaces').notNull().default(false),
    canConnectAgents: boolean('can_connect_agents').notNull().default(false),
    /**
     * Set only through a role the organization named itself: a viewer who may
     * take part in comments and discussions, an editor who may not delete.
     */
    canComment: boolean('can_comment').notNull().default(false),
    canDelete: boolean('can_delete').notNull().default(true),
    /** The named role these permissions came from; `role` holds what it is based on. */
    customRoleId: uuid('custom_role_id').references(() => customRoles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('memberships_workspace_user_key').on(table.workspaceId, table.userId),
    index('memberships_user_idx').on(table.userId),
  ],
);

/**
 * The names of people who have left an organization. What they wrote records an
 * id, and their account goes with them, so the name is kept here for the pages
 * and versions they are the author of.
 */
export const formerMembers = pgTable(
  'former_members',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    /** No foreign key: the account it named is usually gone. */
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    removedAt: timestamp('removed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.userId] })],
);

/**
 * Accounts that run the instance rather than one organization: they may create
 * organizations. Every workspace is an organization; each has its own members,
 * spaces, tokens and administrators, and an instance administrator is not a
 * member of an organization unless they are added to it like anybody else.
 */
export const instanceAdmins = pgTable('instance_admins', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const accessRequestStatus = pgEnum('access_request_status', ['pending', 'approved', 'rejected']);

/**
 * Somebody asking to join an organization from its sign-in page.
 *
 * The account exists from the moment of asking — it holds the password the
 * person chose — but it has no membership, so it can sign in and see nothing
 * but "waiting for approval". An administrator approves with a role, which
 * writes the membership, or rejects, which deletes the account when it belongs
 * to no organization at all.
 */
export const accessRequests = pgTable(
  'access_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** What the person wrote about who they are; shown to administrators only. */
    message: text('message').notNull().default(''),
    status: accessRequestStatus('status').notNull().default('pending'),
    role: membershipRole('role'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decidedBy: text('decided_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [
    index('access_requests_workspace_idx').on(table.workspaceId, table.status, table.createdAt),
    uniqueIndex('access_requests_pending_key')
      .on(table.workspaceId, table.userId)
      .where(sql`${table.status} = 'pending'`),
  ],
);

/**
 * Programmatic tokens issued to agents.
 *
 * The secret half of a token is never stored: only its SHA-256 digest is
 * persisted, and lookups happen through the non-secret `prefix` column so the
 * digest can be compared in constant time.
 */
export const agentTokens = pgTable(
  'agent_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    prefix: text('prefix').notNull().unique(),
    tokenHash: text('token_hash').notNull(),
    scopes: jsonb('scopes').$type<string[]>().notNull().default([]),
    /**
     * The spaces this token may reach, by id. `null` means every space in the
     * workspace, which is what every token issued before spaces existed has.
     * A list is a restriction the handlers enforce the same way they enforce
     * the workspace: a page in a space outside it answers `404`.
     */
    spaceIds: jsonb('space_ids').$type<string[] | null>(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    /**
     * `owner`: the token can do no more than `owner_id` can do right now, and
     * nothing at all once that person is gone. `standalone`: issued before
     * tokens had owners, and limited by its own scopes and spaces only.
     *
     * Kept apart from `owner_id` on purpose. Deleting an account empties the
     * column, and a token that lost its owner must not be mistaken for one that
     * never had any.
     */
    binding: text('binding').$type<'owner' | 'standalone'>().notNull().default('standalone'),
    ownerId: text('owner_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('agent_tokens_workspace_idx').on(table.workspaceId)],
);

/**
 * Append-only record of who did what. Rows are written in the same
 * transaction as the action they describe wherever the action touches the
 * database, so a failed attempt is still forensic signal.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorType: actorType('actor_type').notNull(),
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(),
    target: text('target'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_log_workspace_created_idx').on(table.workspaceId, table.createdAt),
    index('audit_log_actor_idx').on(table.actorType, table.actorId),
  ],
);

/**
 * Spaces: one area of the wiki per project or product, the way Confluence
 * divides a site.
 *
 * Every page belongs to exactly one space, and a page's path is unique within
 * its space rather than within the workspace, so two projects can each have a
 * `/backend`. The key is the short, stable handle people and agents type
 * (`MOBILE`, `API2`): 2–10 uppercase letters or digits, unique per workspace,
 * and never changed after creation, because it is in every URL and every agent
 * prompt that names the space.
 *
 * A space is archived rather than deleted. Its pages stay readable; it drops
 * out of the default listings and takes no new pages.
 */
export const spaces = pgTable(
  'spaces',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    name: text('name').notNull(),
    /** Short Markdown shown on the space overview and in the space list. */
    description: text('description').notNull().default(''),
    /** One emoji or a few characters. */
    icon: text('icon'),
    /** The page shown as the space overview, when one is chosen. */
    homePageId: uuid('home_page_id').references((): AnyPgColumn => pages.id, {
      onDelete: 'set null',
    }),
    /**
     * The page holding this project's working rules, when one is designated.
     *
     * A page rather than a column of Markdown: rules are written in the same
     * editor as everything else, they get revisions, and a diff of "what the
     * rules used to say" is the whole point of keeping them. The column only
     * says *which* page is the rules page; deleting that page clears it.
     */
    rulesPageId: uuid('rules_page_id').references((): AnyPgColumn => pages.id, {
      onDelete: 'set null',
    }),
    settings: jsonb('settings').$type<SpaceSettings>().notNull().default({}),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    /**
     * A restricted space is visible to its members and to workspace
     * administrators, and to nobody else: to everyone else it does not exist,
     * the way a space in another workspace does not. False for every space
     * created before this column, so nothing changes until somebody asks.
     */
    restricted: boolean('restricted').notNull().default(false),
    /** What an open space gives an editor of the workspace who is not listed in it. */
    defaultRole: text('default_role').$type<'editor' | 'viewer'>().notNull().default('editor'),
    /** The agent token that created the space, when it was an agent. */
    createdByToken: uuid('created_by_token').references((): AnyPgColumn => agentTokens.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    uniqueIndex('spaces_workspace_key_key').on(table.workspaceId, table.key),
    check('spaces_key_format', sql`${table.key} ~ '^[A-Z0-9]{2,10}$'`),
    check('spaces_name_length', sql`char_length(${table.name}) between 1 and 100`),
    check('spaces_description_length', sql`char_length(${table.description}) <= 2000`),
    check('spaces_icon_length', sql`${table.icon} is null or char_length(${table.icon}) <= 16`),
  ],
);

/**
 * The ids of the pages a text links to. An SQL function made by migration 0036,
 * so that "who links here" is an index lookup kept current by PostgreSQL itself,
 * whichever path wrote the text.
 */
export const pageLinkIds = (body: AnyPgColumn) => sql<string[]>`page_link_ids(${body})`;

/**
 * Wiki pages.
 *
 * The tree is stored twice on purpose: `parent_id` is the edge a move has to
 * update, and `path` is the materialised path (`/backend/auth`) that makes a
 * subtree query a single prefix scan instead of a recursive walk. The two are
 * kept in step inside one transaction — a move rewrites the descendants' paths
 * with the parent's.
 *
 * Deletion is a soft delete: `deleted_at` is set and the row stays, so its
 * revision history survives. The uniqueness of `path` is therefore scoped to
 * live rows, which is what lets a path be reused after its page is deleted —
 * and to the page's space, so the same path can exist once per space.
 */
export const pages = pgTable(
  'pages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    /** The space the page lives in. A page never changes space. */
    spaceId: uuid('space_id')
      .notNull()
      .references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id').references((): AnyPgColumn => pages.id, {
      onDelete: 'set null',
    }),
    /** Materialised path, always absolute and lowercase: `/backend/auth`. */
    path: text('path').notNull(),
    title: text('title').notNull(),
    kind: pageKind('kind').notNull().default('technical'),
    /** The counterpart of the technical/human pair, when one exists. */
    linkedPageId: uuid('linked_page_id').references((): AnyPgColumn => pages.id, {
      onDelete: 'set null',
    }),
    body: text('body').notNull().default(''),
    summary: text('summary'),
    /** SHA-256 of `body`. Callers echo it back to detect a lost update. */
    contentHash: text('content_hash').notNull(),
    /** Bumped on every write; matches the newest `page_revisions.version`. */
    version: integer('version').notNull().default(1),
    /**
     * Maintained by PostgreSQL, not by the application, so a row written by
     * any path — handler, migration, psql — is searchable. The weights rank a
     * title hit above a summary hit above a body hit.
     *
     * PostgreSQL's `russian` configuration stems words in Latin letters as
     * English and the rest as Russian, so it serves a wiki in either language
     * or both. «ё» is stored as «е», which is how most people type it.
     */
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      sql`setweight(to_tsvector('russian', translate(coalesce("title", ''), 'Ёё', 'Ее')), 'A') || setweight(to_tsvector('russian', translate(coalesce("summary", ''), 'Ёё', 'Ее')), 'B') || setweight(to_tsvector('russian', translate(coalesce("body", ''), 'Ёё', 'Ее')), 'C')`,
    ),
    createdByType: actorType('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    updatedByType: actorType('updated_by_type').notNull(),
    updatedById: text('updated_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    /** Who deleted it; null on pages deleted before this was recorded. */
    deletedByType: actorType('deleted_by_type'),
    deletedById: text('deleted_by_id'),
    /**
     * Set together on a page and everything below it. An archived page can be
     * read and is left out of the tree, of lists and of search.
     */
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    /** When a person last said the page was still right, and who. It holds until the next version. */
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    confirmedById: text('confirmed_by_id'),
    /**
     * Its place among the pages with the same parent, once somebody arranged
     * them by hand. Pages without one come after, by path.
     */
    position: integer('position'),
  },
  (table) => [
    uniqueIndex('pages_space_path_key')
      .on(table.spaceId, table.path)
      .where(isNull(table.deletedAt)),
    index('pages_space_parent_idx').on(table.spaceId, table.parentId),
    index('pages_space_path_idx').on(table.spaceId, table.path),
    index('pages_workspace_updated_idx').on(table.workspaceId, table.updatedAt),
    index('pages_search_idx').using('gin', table.searchVector),
    index('pages_links_idx').using('gin', sql`page_link_ids(${table.body})`),
  ],
);

/** How a revision came to be written. */
export type RevisionOrigin = 'editor' | 'autosave' | 'api' | 'import' | 'restored' | 'reverted';

/**
 * Append-only history. One row per write, including the first, so version 1 of
 * a page is recoverable from the same table as every later one.
 */
export const pageRevisions = pgTable(
  'page_revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pageId: uuid('page_id')
      .notNull()
      .references(() => pages.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    summary: text('summary'),
    contentHash: text('content_hash').notNull(),
    authorType: actorType('author_type').notNull(),
    authorId: text('author_id').notNull(),
    /*
     * What follows is null on revisions written before it was recorded. It is
     * shown as unknown there, never guessed.
     */
    /** Where the page was in the tree as of this version. */
    path: text('path'),
    /** Its path before, when this version moved the page itself. */
    movedFrom: text('moved_from'),
    /** Why, in the author's words. */
    note: text('note'),
    origin: text('origin').$type<RevisionOrigin>(),
    /** The version whose content was brought back. */
    restoredFrom: integer('restored_from'),
    /** People other than the author who typed in the live session it was saved from. */
    contributors: jsonb('contributors').$type<string[]>(),
    linesAdded: integer('lines_added'),
    linesRemoved: integer('lines_removed'),
    /** When the text was last changed where it was brought from. Null for what was written here. */
    writtenAt: timestamp('written_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('page_revisions_page_version_key').on(table.pageId, table.version),
    index('page_revisions_page_created_idx').on(table.pageId, table.createdAt),
    // The change feed of a space reads revisions newest first across pages.
    index('page_revisions_created_idx').on(table.createdAt, table.id),
  ],
);

/**
 * Claims: time-boxed leases on a page, or on a named section of one.
 *
 * A claim is the product's conflict-safe write primitive, so it is a row in
 * PostgreSQL rather than anything held in the application process: the row is
 * what two concurrent writers contend for, and it survives a restart the way an
 * in-memory lock does not.
 *
 * Two partial unique indexes are the safety net under the check the service
 * performs while holding a row lock on the page: at most one active page-level
 * claim per page, and at most one active claim per (page, section). The rule
 * they cannot express — a page-level claim excludes every section claim on that
 * page and the other way round — is enforced inside the same transaction, under
 * `select … for update` on the page row, which is what serialises the
 * check-then-insert. The indexes still catch anything that reaches the insert
 * by another path.
 *
 * "Active" means `released_at is null`. A claim past its TTL is released with
 * reason `expired` rather than merely ignored, so the indexes above describe
 * the same set of rows the service treats as live.
 */
export const claims = pgTable(
  'claims',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    pageId: uuid('page_id')
      .notNull()
      .references(() => pages.id, { onDelete: 'cascade' }),
    /** A named section of the page, or null for the whole page. */
    sectionId: text('section_id'),
    holderType: actorType('holder_type').notNull(),
    holderId: text('holder_id').notNull(),
    /**
     * The holder's display name as it stood when the claim was taken. Presence
     * has to name a holder even after the account is renamed or the token is
     * revoked, and neither id resolves to a name once that happens.
     */
    holderLabel: text('holder_label').notNull(),
    /** The page's content hash when the lease was granted. */
    baseContentHash: text('base_content_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    releasedAt: timestamp('released_at', { withTimezone: true }),
    /** Who ended it: the holder, the sweep (`system`), or an administrator. */
    releasedBy: text('released_by'),
    releaseReason: claimReleaseReason('release_reason'),
  },
  (table) => [
    uniqueIndex('claims_active_page_key')
      .on(table.pageId)
      .where(sql`${table.releasedAt} is null and ${table.sectionId} is null`),
    uniqueIndex('claims_active_section_key')
      .on(table.pageId, table.sectionId)
      .where(sql`${table.releasedAt} is null and ${table.sectionId} is not null`),
    index('claims_workspace_active_idx')
      .on(table.workspaceId, table.expiresAt)
      .where(isNull(table.releasedAt)),
    index('claims_holder_idx').on(table.holderType, table.holderId),
  ],
);

/**
 * Short-lived notes bound to a claim: "rewriting the auth section, leave
 * Overview alone".
 *
 * They are deliberately not revisions. A note is intent while an edit is in
 * flight, not a version of the document, so it never reaches `page_revisions`
 * and it is deleted when the claim it hangs on ends — by release, by expiry or
 * by an administrator.
 */
export const claimNotes = pgTable(
  'claim_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    claimId: uuid('claim_id')
      .notNull()
      .references(() => claims.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    authorType: actorType('author_type').notNull(),
    authorId: text('author_id').notNull(),
    authorLabel: text('author_label').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Mirrors the claim's expiry, so a stale note is invisible even unswept. */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('claim_notes_claim_idx').on(table.claimId),
    index('claim_notes_workspace_expires_idx').on(table.workspaceId, table.expiresAt),
    check('claim_notes_text_length', sql`char_length(${table.text}) <= 2000`),
  ],
);

/**
 * Anchors: the tie between a documentation section and a declaration in the
 * workspace's source repository.
 *
 * The identity of an anchor is `{kind, qualified_name}`, not a location.
 * `file_hint` is where the resolver looks first and nothing more — a
 * declaration moved to another file is the same anchor, found by a
 * repository-wide search for the same identity, and reported as
 * `moved-renamed` rather than as a change to the documentation.
 *
 * `token_hash` is a hash of the parser's token sequence for the declaration,
 * never of its text: a formatter run rewrites text hashes wholesale while
 * changing nothing a reader cares about. For a `fallback` anchor — a block
 * with no resolvable declaration, such as a configuration stanza — the same
 * column holds the hash of the normalised line range instead, and
 * `line_start`/`line_end` are the anchor rather than display metadata.
 *
 * Nothing here is ever rewritten automatically. A state other than `fresh` is
 * shown to a human or an agent, who reviews it and confirms.
 */
export const anchors = pgTable(
  'anchors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    pageId: uuid('page_id')
      .notNull()
      .references(() => pages.id, { onDelete: 'cascade' }),
    /** The section of the page this anchor belongs to, or null for the page. */
    sectionId: text('section_id'),
    /**
     * Grammar the declaration was read with. Plain text rather than an enum:
     * supporting one more language is a table in `@clewwiki/anchors`, and it
     * must not also be a migration.
     */
    language: text('language').notNull(),
    /** Declaration kind as the grammar names it: `func`, `class`, `method`. */
    kind: text('kind').notNull(),
    qualifiedName: text('qualified_name').notNull(),
    /** Enclosing declaration, used by the rename stage of the resolver. */
    container: text('container'),
    /** Repository-relative path where the declaration was last seen. */
    fileHint: text('file_hint').notNull(),
    tokenHash: text('token_hash').notNull(),
    /** Hash of the body tokens alone; what survives a rename. */
    bodyHash: text('body_hash'),
    bodyTokenCount: integer('body_token_count').notNull().default(0),
    lineStart: integer('line_start'),
    lineEnd: integer('line_end'),
    /** True when this anchor is a line range rather than a declaration. */
    fallback: boolean('fallback').notNull().default(false),
    state: anchorState('state').notNull().default('fresh'),
    /** What the last check found: the file it resolved to, a new name, a diff. */
    detail: jsonb('detail').$type<Record<string, unknown>>(),
    /** The ref the last check ran against, and when. */
    lastCheckedRef: text('last_checked_ref'),
    lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
    createdByType: actorType('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('anchors_page_idx').on(table.pageId),
    index('anchors_workspace_state_idx').on(table.workspaceId, table.state),
    index('anchors_workspace_file_idx').on(table.workspaceId, table.fileHint),
    // One anchor per target per section: re-anchoring the same declaration on
    // the same section is an update, not a second row to check twice.
    // Two partial indexes rather than one over a nullable column: in
    // PostgreSQL every null is distinct from every other, so a single index
    // including `section_id` would happily accept the same page-level target
    // twice. Same shape as the claims indexes, for the same reason.
    uniqueIndex('anchors_page_target_key')
      .on(table.pageId, table.kind, table.qualifiedName, table.fileHint)
      .where(isNull(table.sectionId)),
    uniqueIndex('anchors_section_target_key')
      .on(table.pageId, table.sectionId, table.kind, table.qualifiedName, table.fileHint)
      .where(sql`${table.sectionId} is not null`),
  ],
);

/**
 * Skills: reusable instruction packages an agent installs on its own machine.
 *
 * A skill is the `SKILL.md` convention — front matter naming the skill and
 * saying when to use it, then a Markdown body — stored as columns plus a body
 * rather than as one blob, so that listing a space's skills, filtering them by
 * tag and showing a name never means parsing YAML out of text.
 *
 * Its own table rather than a kind of page, because a skill is not part of the
 * page tree: it has no path, no parent, no technical/human counterpart and no
 * claim, and it is addressed by a slug that has to be safe as a directory name
 * on the machine that installs it. What it shares with pages — soft deletion,
 * authorship on both ends, an audit row per change — it shares by shape.
 *
 * `slug` is unique per space among live rows, the same way a page path is, so a
 * deleted skill's slug can be taken again.
 */
export const skills = pgTable(
  'skills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    spaceId: uuid('space_id')
      .notNull()
      .references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
    /** Lowercase words joined by hyphens; also the directory the CLI writes. */
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    /** One line: what the skill does and when an agent should reach for it. */
    description: text('description').notNull(),
    /** The Markdown body, without front matter — that is rebuilt from the columns. */
    body: text('body').notNull().default(''),
    /** Free text, semver-shaped by convention and not by constraint. */
    version: text('version'),
    tags: text('tags').array().notNull().default([]),
    createdByType: actorType('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    updatedByType: actorType('updated_by_type').notNull(),
    updatedById: text('updated_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('skills_space_slug_key')
      .on(table.spaceId, table.slug)
      .where(isNull(table.deletedAt)),
    index('skills_space_updated_idx').on(table.spaceId, table.updatedAt),
    index('skills_workspace_idx').on(table.workspaceId),
    check('skills_slug_format', sql`${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check('skills_slug_length', sql`char_length(${table.slug}) <= 80`),
    check('skills_name_length', sql`char_length(${table.name}) between 1 and 100`),
    check('skills_description_length', sql`char_length(${table.description}) between 1 and 1024`),
    check('skills_version_length', sql`${table.version} is null or char_length(${table.version}) <= 40`),
    // Octets, not characters: the limit exists to bound what a response and a
    // written file carry, and a body of Cyrillic is twice its character count.
    check('skills_body_size', sql`octet_length(${table.body}) <= 262144`),
  ],
);

/**
 * What lies beside a skill's `SKILL.md`: references, templates, programs. They
 * are replaced as a whole when a new archive is uploaded, and kept in the
 * database because they are small — the limits are in `lib/skills/package`.
 */
export const skillFiles = pgTable(
  'skill_files',
  {
    skillId: uuid('skill_id')
      .notNull()
      .references((): AnyPgColumn => skills.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    data: bytea('data').notNull(),
    size: integer('size').notNull(),
    sha256: text('sha256').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.skillId, table.path] }),
    check('skill_files_path_length', sql`char_length(${table.path}) between 1 and 400`),
    check('skill_files_size', sql`${table.size} <= 1048576`),
  ],
);

/** One file of a skill as a revision remembers it; the bytes are in `skillBlobs`. */
export interface SkillRevisionFile {
  path: string;
  size: number;
  sha256: string;
}

/**
 * Every state a skill has been in, the current one included, so that a skill
 * somebody overwrote — a person or an agent — can be read and put back.
 */
export const skillRevisions = pgTable(
  'skill_revisions',
  {
    skillId: uuid('skill_id')
      .notNull()
      .references((): AnyPgColumn => skills.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    body: text('body').notNull(),
    version: text('version'),
    tags: text('tags').array().notNull().default([]),
    files: jsonb('files').$type<SkillRevisionFile[]>().notNull().default([]),
    /** The revision this one put back, when it is a restore. */
    restoredFrom: integer('restored_from'),
    authorType: actorType('author_type').notNull(),
    authorId: text('author_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.skillId, table.number] })],
);

/** The bytes behind `skillRevisions.files`: each distinct content of a skill once. */
export const skillBlobs = pgTable(
  'skill_blobs',
  {
    skillId: uuid('skill_id')
      .notNull()
      .references((): AnyPgColumn => skills.id, { onDelete: 'cascade' }),
    sha256: text('sha256').notNull(),
    data: bytea('data').notNull(),
  },
  (table) => [primaryKey({ columns: [table.skillId, table.sha256] })],
);

/**
 * Imports: a batch of documentation brought in from somewhere else.
 *
 * The table exists because an import is staged rather than applied. Parsing a
 * Confluence space or a PDF produces a guess about structure, and a guess must
 * not silently become somebody's wiki — so the parsed result lands in
 * `import_items`, a person reads it, edits the target paths, unticks what they
 * do not want, and only then does anything reach `pages`. That review step is
 * the product decision this schema encodes.
 *
 * `params` records what the import was pointed at and never how it got in. A
 * Confluence import stores the site address and the space key; the e-mail and
 * API token it used exist in memory for the length of one request and are
 * written nowhere — not here, not in the audit log, not in an error message.
 *
 * An import is deleted with its items once it has been applied and nobody needs
 * the record any more; the pages it created are ordinary pages and stay.
 */
export const imports = pgTable(
  'imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    /** The space the pages will be created in. An import never spans spaces. */
    spaceId: uuid('space_id')
      .notNull()
      .references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
    source: importSource('source').notNull(),
    status: importStatus('status').notNull().default('pending'),
    /**
     * The person who started it. Agent tokens cannot import — an import is a
     * bulk, irreversible-by-default write of somebody else's documents, and it
     * is reviewed by a human before it happens — so this is always a user.
     */
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    /** What the import was pointed at. Never a credential. */
    params: jsonb('params').$type<Record<string, unknown>>().notNull().default({}),
    /** Counts filled in as the import progresses: parsed, created, skipped. */
    stats: jsonb('stats').$type<Record<string, unknown>>().notNull().default({}),
    /** Why it failed, in the words the caller was given. */
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('imports_space_created_idx').on(table.spaceId, table.createdAt),
    index('imports_workspace_status_idx').on(table.workspaceId, table.status),
  ],
);

/**
 * One page-to-be of an import.
 *
 * `source_id` is the identity the source itself used — a Confluence page id, a
 * path inside a ZIP — and `parent_source_id` refers to it, so the tree survives
 * re-ordering and a reviewer moving a page. `markdown` holds the converted body
 * with its intra-import links still as placeholders; they are resolved when the
 * preview is rendered and again when the import is applied, which is what keeps
 * a link correct after a target path is edited.
 *
 * `decision` is the reviewer's: `create` by default, `skip` for anything they
 * do not want, `overwrite` for a path that already has a page and should be
 * replaced. `created_page_id` is filled in when the item is applied, so an
 * import that is applied twice does not create the same page twice.
 */
export const importItems = pgTable(
  'import_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    importId: uuid('import_id')
      .notNull()
      .references((): AnyPgColumn => imports.id, { onDelete: 'cascade' }),
    sourceId: text('source_id').notNull(),
    title: text('title').notNull(),
    /** Absolute, normalised, unique within the import. A reviewer may change it. */
    targetPath: text('target_path').notNull(),
    parentSourceId: text('parent_source_id'),
    markdown: text('markdown').notNull().default(''),
    /** What the converter could not carry across, as `{code, detail}` objects. */
    warnings: jsonb('warnings').$type<Array<Record<string, unknown>>>().notNull().default([]),
    decision: importDecision('decision').notNull().default('create'),
    /** When the source says the page was last changed. */
    writtenAt: timestamp('written_at', { withTimezone: true }),
    createdPageId: uuid('created_page_id').references((): AnyPgColumn => pages.id, {
      onDelete: 'set null',
    }),
    ordering: integer('ordering').notNull().default(0),
  },
  (table) => [
    uniqueIndex('import_items_import_source_key').on(table.importId, table.sourceId),
    index('import_items_import_ordering_idx').on(table.importId, table.ordering),
  ],
);

/**
 * The images an import brought with it, held until it is applied.
 *
 * An image belongs to a page, and between staging and applying there is no
 * page — so the bytes wait here, keyed by the path the archive had them under,
 * which is what the `clewwiki-import-image:` placeholders in `markdown` name.
 * Applying copies each one into `page_images` for every page that shows it and
 * empties this table for the import; cancelling empties it too, and deleting
 * the import takes whatever is left. They were validated when they were staged
 * — type from the bytes, size, room in the store — so what is here is what
 * `page_images` will take.
 */
export const importImages = pgTable(
  'import_images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    importId: uuid('import_id')
      .notNull()
      .references((): AnyPgColumn => imports.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    contentType: text('content_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    data: bytea('data').notNull(),
  },
  (table) => [
    uniqueIndex('import_images_import_key').on(table.importId, table.key),
    check('import_images_size', sql`octet_length(${table.data}) <= 10485760`),
  ],
);

/**
 * Discussions: where agents and people working in parallel talk to each other
 * about work that crosses more than one of their areas.
 *
 * The table exists because that conversation has to happen somewhere and must
 * not stay. "I am changing the auth contract, does anything of yours depend on
 * it?" is worth saying and worth answering; six months later it is clutter that
 * a reader has to wade through to find out what was actually decided. So the
 * thread is ephemeral — closed when it goes quiet, deleted a week after it is
 * resolved — and the outcome is promoted to a **decision page**, which is an
 * ordinary page of the space: versioned, searchable, exportable, linkable.
 *
 * `expires_at` is the one column the sweep reads. While a discussion is open it
 * holds "when this will be closed for inactivity" (last activity plus the
 * space's idle window); once it is resolved it holds "when this will be
 * deleted" (resolution plus the space's retention window). One deadline, one
 * index, and the UI can always say when a thread goes away.
 *
 * `decision_page_id` points at the page the resolution produced. Deleting the
 * discussion never touches it: the reference goes the other way, so the page
 * outlives the conversation that produced it, which is the entire point.
 */
export const discussions = pgTable(
  'discussions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    spaceId: uuid('space_id')
      .notNull()
      .references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    status: discussionStatus('status').notNull().default('open'),
    openedByType: actorType('opened_by_type').notNull(),
    openedById: text('opened_by_id').notNull(),
    /**
     * The opener's display name as it stood when the thread was opened, for the
     * same reason a claim snapshots its holder: the thread has to name who
     * started it after the account is renamed or the token revoked.
     */
    openedByLabel: text('opened_by_label').notNull(),
    /** The page the discussion is about, when it is about one. */
    pageId: uuid('page_id').references((): AnyPgColumn => pages.id, { onDelete: 'set null' }),
    /** A named section of that page, or null for the whole page. */
    sectionId: text('section_id'),
    /** The line of development — a branch — this thread is a problem of, if any. */
    streamId: uuid('stream_id').references((): AnyPgColumn => devStreams.id, { onDelete: 'set null' }),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    /** Who resolved it: an actor id, or `system` when the sweep closed it. */
    resolvedBy: text('resolved_by'),
    /** The page the decision was written to. Never deleted with the thread. */
    decisionPageId: uuid('decision_page_id').references((): AnyPgColumn => pages.id, {
      onDelete: 'set null',
    }),
    /** When this thread is next acted on: closed while open, deleted once resolved. */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('discussions_space_status_idx').on(table.spaceId, table.status, table.lastActivityAt),
    index('discussions_space_activity_idx').on(table.spaceId, table.lastActivityAt),
    index('discussions_workspace_expires_idx').on(table.workspaceId, table.expiresAt),
    index('discussions_page_idx').on(table.pageId),
    check('discussions_title_length', sql`char_length(${table.title}) between 1 and 200`),
  ],
);

/**
 * One message in a discussion.
 *
 * Markdown, capped at 8 KB of octets rather than characters — the limit exists
 * to bound what a thread costs to read back, and a message of Cyrillic is twice
 * its character count. Deleted with its discussion; there is no soft delete,
 * because a thread that is gone is gone.
 *
 * Message bodies are text other people and other agents wrote. Every path that
 * hands them to an agent says so.
 */
export const discussionMessages = pgTable(
  'discussion_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    discussionId: uuid('discussion_id')
      .notNull()
      .references((): AnyPgColumn => discussions.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    authorType: actorType('author_type').notNull(),
    authorId: text('author_id').notNull(),
    authorLabel: text('author_label').notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('discussion_messages_discussion_idx').on(table.discussionId, table.createdAt),
    index('discussion_messages_workspace_idx').on(table.workspaceId),
    check('discussion_messages_body_size', sql`octet_length(${table.body}) between 1 and 8192`),
  ],
);

/**
 * Page reviews: one row per act of a person looking at what agents changed on a
 * page and deciding about it.
 *
 * Agents write without asking — that is what makes them useful — so the review
 * comes after the write, not before it. A row covers a *range* of versions
 * rather than one revision, because that is how the work is actually read: an
 * agent that touched a page four times in an afternoon produced one change as
 * far as the reader is concerned, and what they compare is the page as they
 * last knew it (`from_version`, exclusive) with the page as it stands
 * (`to_version`, inclusive).
 *
 * What still needs a look is derived, never stored: the newest version that a
 * person wrote or accepted is the baseline, and agent revisions after it are
 * pending. A person editing the page therefore settles everything before their
 * edit without a row here, and a `reverted` row is followed by the revision the
 * revert wrote (`result_version`), which is a person's and so a baseline too.
 *
 * `from_version` is 0 when the page has no baseline at all — an agent created
 * it and nobody has looked since. Such a page can be accepted and cannot be
 * reverted: there is nothing to put it back to, and removing it is a delete.
 */
export const pageReviews = pgTable(
  'page_reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    spaceId: uuid('space_id')
      .notNull()
      .references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
    pageId: uuid('page_id')
      .notNull()
      .references((): AnyPgColumn => pages.id, { onDelete: 'cascade' }),
    decision: reviewDecision('decision').notNull(),
    /** The baseline the reviewer compared against; exclusive, 0 for none. */
    fromVersion: integer('from_version').notNull(),
    /** The newest version the reviewer saw; inclusive. */
    toVersion: integer('to_version').notNull(),
    /** The version the revert wrote. Null for `accepted`. */
    resultVersion: integer('result_version'),
    /** Always a person: an agent token cannot review. */
    reviewerId: text('reviewer_id').notNull(),
    /** The reviewer's name as it stood, for the same reason a claim snapshots its holder. */
    reviewerLabel: text('reviewer_label').notNull(),
    /** Why, in the reviewer's words. What an agent reads to learn what was wrong. */
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('page_reviews_page_idx').on(table.pageId, table.toVersion),
    index('page_reviews_space_created_idx').on(table.spaceId, table.createdAt),
    check(
      'page_reviews_version_range',
      sql`${table.fromVersion} >= 0 and ${table.toVersion} > ${table.fromVersion}`,
    ),
    check(
      'page_reviews_note_length',
      sql`${table.note} is null or char_length(${table.note}) between 1 and 2000`,
    ),
  ],
);

/**
 * Comments on a page, each thread attached to one paragraph of it or to the
 * page as a whole.
 *
 * A review note says why a change was reverted; a comment says *where* the
 * problem is. A thread is a root row and its replies (`parent_id`), one level
 * deep — a comment is a remark about a paragraph, not a forum.
 *
 * The anchor lives on the root: `block_fingerprint` is a fingerprint of the
 * paragraph's text, `block_index` where it was and `version` the version the
 * commenter was reading. A comment follows its paragraph through edits
 * elsewhere on the page and is reported as outdated once the paragraph itself
 * is rewritten — never moved to whatever took its place. `quote` keeps an
 * excerpt so an outdated comment can still show what it was about. All four are
 * null for a comment on the page as a whole.
 *
 * Unlike discussions, comments stay: a resolved thread is the record of what a
 * reviewer asked for and what was done about it. They go when the page goes.
 * Bodies are text other people and other agents wrote, and every path that
 * hands them to an agent says so.
 */
export const pageComments = pgTable(
  'page_comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    spaceId: uuid('space_id')
      .notNull()
      .references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
    pageId: uuid('page_id')
      .notNull()
      .references((): AnyPgColumn => pages.id, { onDelete: 'cascade' }),
    /** Null for the comment that opens a thread; the root's id for a reply. */
    parentId: uuid('parent_id').references((): AnyPgColumn => pageComments.id, {
      onDelete: 'cascade',
    }),
    /** The version the commenter was reading. Root only. */
    version: integer('version'),
    blockFingerprint: text('block_fingerprint'),
    blockIndex: integer('block_index'),
    quote: text('quote'),
    authorType: actorType('author_type').notNull(),
    authorId: text('author_id').notNull(),
    authorLabel: text('author_label').notNull(),
    body: text('body').notNull(),
    /** Root only. A resolved thread takes no more replies until it is reopened. */
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolvedByType: actorType('resolved_by_type'),
    resolvedById: text('resolved_by_id'),
    resolvedByLabel: text('resolved_by_label'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('page_comments_page_idx').on(table.pageId, table.createdAt),
    index('page_comments_parent_idx').on(table.parentId, table.createdAt),
    // The open threads of a space: what is still waiting for somebody.
    index('page_comments_space_open_idx')
      .on(table.spaceId, table.createdAt)
      .where(sql`${table.parentId} is null and ${table.resolvedAt} is null`),
    check('page_comments_body_size', sql`octet_length(${table.body}) between 1 and 8192`),
    check(
      'page_comments_anchor_shape',
      sql`(${table.blockFingerprint} is null and ${table.blockIndex} is null and ${table.quote} is null)
        or (${table.parentId} is null and ${table.blockFingerprint} is not null and ${table.blockIndex} is not null and ${table.blockIndex} >= 0 and ${table.quote} is not null and ${table.version} is not null)`,
    ),
    check(
      'page_comments_reply_shape',
      sql`${table.parentId} is null or (${table.resolvedAt} is null and ${table.version} is null)`,
    ),
  ],
);

/**
 * The unsaved state of a live editing session, one row per page.
 *
 * People editing a page together share a CRDT document that lives in the
 * application's memory. This row is what survives when that memory does not —
 * a restart, a deploy — and what is left when the last person closes the tab
 * without saving: the next person to open the editor finds the text as it was
 * left rather than as it was last saved.
 *
 * `base_content_hash` is the version of the page the session was editing. The
 * state is only ever resumed against that exact version: if the page has been
 * written since — an agent took it once the session's claim lapsed — the row
 * describes edits to a text that no longer exists, and it is discarded rather
 * than merged. A row is deleted when the session saves with nobody left in it,
 * and goes with its page.
 *
 * The state is an encoded Yjs update: opaque bytes produced by browsers. It is
 * never parsed into a page by the server, never handed to an agent, and bounded
 * in size before it is stored.
 */
export const pageCollabStates = pgTable(
  'page_collab_states',
  {
    pageId: uuid('page_id')
      .primaryKey()
      .references((): AnyPgColumn => pages.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    baseVersion: integer('base_version').notNull(),
    baseContentHash: text('base_content_hash').notNull(),
    state: bytea('state').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('page_collab_states_workspace_idx').on(table.workspaceId),
    check('page_collab_states_size', sql`octet_length(${table.state}) <= 33554432`),
  ],
);

/**
 * Text typed in a live session and never saved, over a version of the page that
 * somebody has since replaced. It cannot be merged by itself, so it is kept
 * here for a person to read, copy from and delete.
 */
export const pageUnsavedTexts = pgTable(
  'page_unsaved_texts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pageId: uuid('page_id')
      .notNull()
      .references((): AnyPgColumn => pages.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    baseVersion: integer('base_version').notNull(),
    state: bytea('state').notNull(),
    typedAt: timestamp('typed_at', { withTimezone: true }).notNull(),
    /** Deleted by whoever wrote it, rather than left behind by another version. */
    discarded: boolean('discarded').notNull().default(false),
  },
  (table) => [
    index('page_unsaved_texts_page_idx').on(table.pageId, table.typedAt),
    index('page_unsaved_texts_workspace_idx').on(table.workspaceId),
    check('page_unsaved_texts_size', sql`octet_length(${table.state}) <= 33554432`),
  ],
);

/**
 * Images uploaded into pages.
 *
 * Bytes live in the database, next to the pages that show them: one backup
 * restores a wiki whole, the container keeps its read-only filesystem, and an
 * image can only ever be read through a handler that has checked who is asking.
 * The price is paid in size, so an image is bounded here as well as in the
 * handler, and only raster formats a browser decodes without running anything
 * are accepted — the type stored is the one detected from the bytes, never the
 * one the client claimed, and it is the only type the image is served as.
 *
 * An image belongs to a page and is visible to whoever can see that page, in
 * whichever space the page is now. `page_id` is null only between an upload
 * from the new-page form and the save that creates the page; until then the
 * image is visible inside `space_id`, and one never claimed by a page is swept.
 * `space_id` is where it was uploaded and stops mattering once it is attached.
 */
export const pageImages = pgTable(
  'page_images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    spaceId: uuid('space_id')
      .notNull()
      .references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
    pageId: uuid('page_id').references((): AnyPgColumn => pages.id, { onDelete: 'cascade' }),
    contentType: text('content_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    sha256: text('sha256').notNull(),
    data: bytea('data').notNull(),
    createdByType: actorType('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('page_images_page_idx').on(table.pageId, table.sha256),
    index('page_images_workspace_created_idx').on(table.workspaceId, table.createdAt),
    index('page_images_unattached_idx').on(table.createdAt).where(sql`${table.pageId} is null`),
    check('page_images_size', sql`octet_length(${table.data}) <= 10485760`),
    check(
      'page_images_type',
      sql`${table.contentType} in ('image/png', 'image/jpeg', 'image/gif', 'image/webp')`,
    ),
  ],
);

/**
 * A file attached to a page — any kind of file, kept in versions.
 *
 * The row is the file as a name on a page; its content is its versions.
 * Uploading a name the page already has, in any case, makes the next version of
 * that file rather than a second file, which is what lets a page be the place a
 * release is published and its artifacts be replaced without their address
 * changing. `latest_version` is the number the next download of the file gets,
 * kept here so that listing a page's files is one read.
 *
 * Like an image, a file is visible to whoever can see its page, in whichever
 * space the page is now, and goes with the page.
 */
export const pageFiles = pgTable(
  'page_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    /** The page it is attached to; null for a file that belongs to the space itself. */
    pageId: uuid('page_id').references((): AnyPgColumn => pages.id, { onDelete: 'cascade' }),
    /** Set exactly when there is no page: a page's file is wherever its page is. */
    spaceId: uuid('space_id').references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
    /** `designs/2026`, without outer slashes; empty at the top. Files of a space only. */
    folder: text('folder').notNull().default(''),
    name: text('name').notNull(),
    latestVersion: integer('latest_version').notNull(),
    createdByType: actorType('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    /** In the trash since; every version is kept until somebody deletes it for good. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedByType: actorType('deleted_by_type'),
    deletedById: text('deleted_by_id'),
    deletedByLabel: text('deleted_by_label'),
  },
  (table) => [
    uniqueIndex('page_files_page_name_key')
      .on(table.pageId, sql`lower(${table.name})`)
      .where(isNull(table.deletedAt)),
    uniqueIndex('page_files_space_name_key')
      .on(table.spaceId, sql`lower(${table.folder})`, sql`lower(${table.name})`)
      .where(isNull(table.deletedAt)),
    check('page_files_one_home', sql`(${table.pageId} is null) <> (${table.spaceId} is null)`),
    check('page_files_folder', sql`char_length(${table.folder}) <= 300 and (${table.folder} = '' or ${table.pageId} is null)`),
    index('page_files_workspace_idx').on(table.workspaceId),
    check('page_files_name_length', sql`char_length(${table.name}) between 1 and 200`),
    check('page_files_latest_version', sql`${table.latestVersion} >= 1`),
  ],
);

/**
 * A folder of a space's files, so that it exists with nothing in it.
 *
 * A file still names its folder as text (`page_files.folder`), and a folder
 * that only a file names is listed too: this table adds the empty ones.
 */
export const spaceFolders = pgTable(
  'space_folders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    spaceId: uuid('space_id')
      .notNull()
      .references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
    /** The whole path, `designs/2026`, as `page_files.folder` has it. */
    path: text('path').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('space_folders_space_path_key').on(table.spaceId, sql`lower(${table.path})`),
    check('space_folders_path_length', sql`char_length(${table.path}) between 1 and 300`),
  ],
);

/**
 * One version of a file: which bytes, who put them there, and why.
 *
 * Versions are only ever added. Going back to an older one adds a new version
 * with the old bytes (`restored_from`), so the history of a file is also the
 * history of what it was at every moment, and nobody who downloaded version 3
 * finds that version 3 has changed. The bytes are the blob `sha256` names in
 * `file_blobs`; the label is kept with the version because a download should
 * look the same whenever it is made.
 */
export const pageFileVersions = pgTable(
  'page_file_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id')
      .notNull()
      .references((): AnyPgColumn => pageFiles.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    sha256: text('sha256').notNull(),
    byteSize: bigint('byte_size', { mode: 'number' }).notNull(),
    contentType: text('content_type').notNull(),
    note: text('note'),
    restoredFrom: integer('restored_from'),
    createdByType: actorType('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdByLabel: text('created_by_label').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('page_file_versions_file_version_key').on(table.fileId, table.version),
    index('page_file_versions_workspace_created_idx').on(table.workspaceId, table.createdAt),
    index('page_file_versions_blob_idx').on(table.workspaceId, table.sha256),
    check('page_file_versions_version', sql`${table.version} >= 1`),
    check('page_file_versions_note_length', sql`char_length(${table.note}) <= 1000`),
  ],
);

/**
 * The blobs a workspace's files are stored as, one row per distinct content.
 *
 * The bytes are in the file store under `<workspace>/<sha256>`; this row is how
 * the database knows they are there, what they weigh against the workspace's
 * quota, and when they stop being needed. A blob no version refers to is not
 * removed at once: the sweep removes it once it has been unreferenced and
 * untouched for a while, and takes the row's lock to do it, so an upload of the
 * same bytes at that moment either keeps it or waits and writes it again.
 */
export const fileBlobs = pgTable(
  'file_blobs',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    sha256: text('sha256').notNull(),
    byteSize: bigint('byte_size', { mode: 'number' }).notNull(),
    touchedAt: timestamp('touched_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.sha256] }),
    index('file_blobs_touched_idx').on(table.touchedAt),
  ],
);

/**
 * The versions of files an import brought with it, held until it is applied.
 *
 * Unlike an image, the bytes are not here: an attachment can be hundreds of
 * megabytes, so each version is put in the file store as it is downloaded, and
 * this row is what holds on to it — the blob sweep leaves alone any blob a row
 * here names. Applying turns the rows of a page into that page's files, in
 * `position` order, and empties the table for the import; cancelling or
 * deleting the import drops the rows, and the sweep then takes the bytes.
 *
 * `source_id` is the page the file was attached to at the source (an import
 * item's `source_id`); `source_version`, `source_author` and `source_created_at`
 * are what the source said about the version, kept so the history reads as it
 * did there.
 */
export const importFileVersions = pgTable(
  'import_file_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    importId: uuid('import_id')
      .notNull()
      .references((): AnyPgColumn => imports.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    sourceId: text('source_id').notNull(),
    name: text('name').notNull(),
    position: integer('position').notNull(),
    sha256: text('sha256').notNull(),
    byteSize: bigint('byte_size', { mode: 'number' }).notNull(),
    contentType: text('content_type').notNull(),
    note: text('note'),
    sourceVersion: integer('source_version'),
    sourceAuthor: text('source_author'),
    sourceCreatedAt: timestamp('source_created_at', { withTimezone: true }),
    /** For a file from an archive: the placeholder key its page links to it by. */
    sourceKey: text('source_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('import_file_versions_import_idx').on(table.importId, table.sourceId, table.position),
    index('import_file_versions_blob_idx').on(table.workspaceId, table.sha256),
  ],
);

/**
 * Somebody watching a page or a whole space for new versions of its files.
 *
 * Nothing is sent: a watch is what makes the inbox include a new version of a
 * file there, by somebody else. Like every other inbox item it is read under
 * the watcher's visibility at the moment the inbox is opened, so a watch on a
 * space the watcher can no longer see simply stops producing anything.
 */
export const watches = pgTable(
  'watches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorType: actorType('actor_type').notNull(),
    actorId: text('actor_id').notNull(),
    spaceId: uuid('space_id').references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
    pageId: uuid('page_id').references((): AnyPgColumn => pages.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('watches_actor_space_key')
      .on(table.actorType, table.actorId, table.spaceId)
      .where(sql`${table.spaceId} is not null`),
    uniqueIndex('watches_actor_page_key')
      .on(table.actorType, table.actorId, table.pageId)
      .where(sql`${table.pageId} is not null`),
    index('watches_actor_idx').on(table.workspaceId, table.actorType, table.actorId),
    check('watches_one_target', sql`(${table.spaceId} is not null) <> (${table.pageId} is not null)`),
  ],
);

/**
 * An invitation to join the workspace.
 *
 * There is no self-registration and no mail transport, so a person joins the
 * way an agent does: an administrator creates a secret and hands it over by
 * whatever channel they trust. The secret is a link, good once, for one e-mail
 * address and one role, for a week. Only its hash is stored — like an agent
 * token, the link is shown exactly once, when it is made.
 *
 * A row is never deleted by being used: `accepted_at` and `accepted_user_id`
 * say who came of it, which is the audit trail of how every account after the
 * first came into existence.
 */
export const invitations = pgTable(
  'invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    /** Lower-cased. The account that accepts is created with exactly this address. */
    email: text('email').notNull(),
    role: membershipRole('role').notNull(),
    /** A role the organization named, when that is what the invitation gives. */
    customRoleId: uuid('custom_role_id').references(() => customRoles.id, { onDelete: 'set null' }),
    prefix: text('prefix').notNull().unique(),
    tokenHash: text('token_hash').notNull(),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedUserId: text('accepted_user_id').references(() => users.id, { onDelete: 'set null' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    index('invitations_workspace_idx').on(table.workspaceId, table.createdAt),
    check('invitations_email_lower', sql`${table.email} = lower(${table.email})`),
  ],
);

/**
 * A link that lets one member choose a new password.
 *
 * No mail is sent from here, so "forgot my password" cannot be self-service:
 * there is nowhere to send the proof. An administrator makes the link and hands
 * it over, exactly as they do an invitation, and it is built the same way — the
 * link is shown once, only the hash of its secret is kept, it works once. It
 * lives for a day rather than a week, because it opens an account that already
 * holds something.
 */
export const passwordResets = pgTable(
  'password_resets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    prefix: text('prefix').notNull().unique(),
    tokenHash: text('token_hash').notNull(),
    /**
     * How whoever holds the link was shown to own the account: an administrator
     * vouched for them (`created_by`), the link went to the account's own
     * address, or it was made by whoever runs the server.
     */
    origin: text('origin').$type<'admin' | 'email' | 'operator'>().notNull().default('admin'),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [index('password_resets_user_idx').on(table.userId, table.createdAt)],
);

/**
 * Who a message or a comment was addressed to.
 *
 * Writing `@[Name]` or `@name` in a discussion message or a comment brings that
 * person or agent in: it shows up in their inbox whether or not they were in
 * the thread. The name is resolved once, when the text is posted, against the
 * members and the live tokens of the workspace — so a later rename, or a new
 * member with the same name, does not change who was asked.
 *
 * A row belongs to the message or comment it was written in and goes when that
 * goes: it cannot outlive a discussion that was cleaned up. Whether the person
 * it names can *see* the thing is not decided here — a mention of somebody who
 * cannot see the space is stored and simply never shown to them, because the
 * inbox applies the reader's visibility when it is read.
 */
export const mentions = pgTable(
  'mentions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id').references((): AnyPgColumn => discussionMessages.id, {
      onDelete: 'cascade',
    }),
    commentId: uuid('comment_id').references((): AnyPgColumn => pageComments.id, {
      onDelete: 'cascade',
    }),
    /** A name in the text of a page: one row per page and person, moved on when the name is written again. */
    pageId: uuid('page_id').references((): AnyPgColumn => pages.id, { onDelete: 'cascade' }),
    /** The version that brought the name in; its author is who mentioned. */
    pageVersion: integer('page_version'),
    /** A name in a reviewer's note. */
    reviewId: uuid('review_id').references((): AnyPgColumn => pageReviews.id, { onDelete: 'cascade' }),
    actorType: actorType('actor_type').notNull(),
    actorId: text('actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('mentions_actor_idx').on(table.workspaceId, table.actorType, table.actorId, table.createdAt),
    uniqueIndex('mentions_message_actor_key').on(table.messageId, table.actorType, table.actorId),
    uniqueIndex('mentions_comment_actor_key').on(table.commentId, table.actorType, table.actorId),
    uniqueIndex('mentions_page_actor_key').on(table.pageId, table.actorType, table.actorId),
    uniqueIndex('mentions_review_actor_key').on(table.reviewId, table.actorType, table.actorId),
    check(
      'mentions_one_source',
      sql`num_nonnulls(${table.messageId}, ${table.commentId}, ${table.pageId}, ${table.reviewId}) = 1`,
    ),
    check('mentions_page_version', sql`(${table.pageId} is null) = (${table.pageVersion} is null)`),
  ],
);

/**
 * How far each person and each agent has read their inbox.
 *
 * The inbox itself is not stored. What somebody should hear about — an answer
 * in a discussion they took part in, a reply under their comment, a comment on
 * or a review of what they wrote — is already in the tables those things live
 * in, and is read from there when the inbox is opened, under the visibility the
 * caller has at that moment. A stored notification would outlive the discussion
 * it came from and the membership that made it visible. So the only thing kept
 * is this: one timestamp per actor, everything after it is unread.
 */
export const inboxMarks = pgTable(
  'inbox_marks',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorType: actorType('actor_type').notNull(),
    actorId: text('actor_id').notNull(),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.actorType, table.actorId] })],
);

/**
 * Where a space's news goes: one address per space, a chat's incoming webhook or
 * a program of the team's own.
 *
 * Nothing is queued. The audit log already has a row for everything that
 * happened, written in the same transaction as the change; `sentUntil` is how far
 * into it the address has been told, and stays put while the address is down.
 */
export const spaceWebhooks = pgTable('space_webhooks', {
  spaceId: uuid('space_id')
    .primaryKey()
    .references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
  /** Encrypted: whoever has a chat's webhook address can write to the chat. */
  urlSealed: text('url_sealed').notNull(),
  /** Shown instead of the address. */
  host: text('host').notNull(),
  /** Encrypted key the messages are signed with. */
  secretSealed: text('secret_sealed').notNull(),
  /** Which kinds of news; see `lib/webhooks/events`. */
  topics: text('topics').array().notNull(),
  /** The language of the sentences, that of whoever set it up. */
  locale: text('locale').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  sentUntil: timestamp('sent_until', { withTimezone: true }).notNull(),
  triedAt: timestamp('tried_at', { withTimezone: true }),
  failingSince: timestamp('failing_since', { withTimezone: true }),
  /** A short reason, never the answer's body. */
  lastError: text('last_error'),
});

/**
 * The daily message about what waits for a person, where the instance sends mail.
 * No row means nothing was sent or decided yet, and the message is on.
 */
export const mailDigests = pgTable('mail_digests', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(true),
  /** The language the person last read the interface in: there is no browser to ask when the message goes out. */
  locale: text('locale'),
  /** When this day's message was taken on, by whichever replica got there first. */
  triedAt: timestamp('tried_at', { withTimezone: true }),
  /** Everything up to here has been told, or there was nothing to tell. A failed message leaves it where it was. */
  coveredUntil: timestamp('covered_until', { withTimezone: true }),
});

/**
 * Who may see a restricted space.
 *
 * Membership is about visibility and nothing more: a member of a restricted
 * space can do there what their workspace role lets them do anywhere else. The
 * rows mean nothing while the space is not restricted, and are kept when the
 * restriction is lifted, so switching it back on does not mean listing everyone
 * again. Workspace administrators need no row: they see every space, because
 * they can issue a token that does.
 */
export type SpaceRole = 'admin' | 'editor' | 'viewer';

export const spaceMembers = pgTable(
  'space_members',
  {
    spaceId: uuid('space_id')
      .notNull()
      .references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    /** What this person may do here. Never more than reading for a viewer of the workspace. */
    role: text('role').$type<SpaceRole>().notNull().default('editor'),
    addedBy: text('added_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.spaceId, table.userId] }),
    index('space_members_user_idx').on(table.userId, table.workspaceId),
  ],
);

export type PageImage = typeof pageImages.$inferSelect;
export type PageFileRow = typeof pageFiles.$inferSelect;
export type PageFileVersionRow = typeof pageFileVersions.$inferSelect;
export type WatchRow = typeof watches.$inferSelect;
export type Workspace = typeof workspaces.$inferSelect;
export type Space = typeof spaces.$inferSelect;
export type NewSpace = typeof spaces.$inferInsert;
export type User = typeof users.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type MembershipRole = (typeof membershipRole.enumValues)[number];
export type AgentToken = typeof agentTokens.$inferSelect;
export type AuditLogRow = typeof auditLog.$inferSelect;
export type Page = typeof pages.$inferSelect;
export type NewPage = typeof pages.$inferInsert;
export type PageKind = (typeof pageKind.enumValues)[number];
export type PageRevision = typeof pageRevisions.$inferSelect;
export type ActorKind = (typeof actorType.enumValues)[number];
export type Claim = typeof claims.$inferSelect;
export type NewClaim = typeof claims.$inferInsert;
export type ClaimReleaseReason = (typeof claimReleaseReason.enumValues)[number];
export type ClaimNote = typeof claimNotes.$inferSelect;
export type Anchor = typeof anchors.$inferSelect;
export type NewAnchor = typeof anchors.$inferInsert;
export type AnchorStateValue = (typeof anchorState.enumValues)[number];
export type Skill = typeof skills.$inferSelect;
export type NewSkill = typeof skills.$inferInsert;
export type ImportRow = typeof imports.$inferSelect;
export type NewImportRow = typeof imports.$inferInsert;
export type ImportItemRow = typeof importItems.$inferSelect;
export type NewImportItemRow = typeof importItems.$inferInsert;
export type ImportSourceValue = (typeof importSource.enumValues)[number];
export type ImportStatusValue = (typeof importStatus.enumValues)[number];
export type ImportDecisionValue = (typeof importDecision.enumValues)[number];
export type DiscussionRow = typeof discussions.$inferSelect;
export type NewDiscussionRow = typeof discussions.$inferInsert;
export type DiscussionMessageRow = typeof discussionMessages.$inferSelect;
export type NewDiscussionMessageRow = typeof discussionMessages.$inferInsert;
export type DiscussionStatusValue = (typeof discussionStatus.enumValues)[number];
export type PageReviewRow = typeof pageReviews.$inferSelect;
export type NewPageReviewRow = typeof pageReviews.$inferInsert;
export type ReviewDecisionValue = (typeof reviewDecision.enumValues)[number];
export type PageCommentRow = typeof pageComments.$inferSelect;
export type NewPageCommentRow = typeof pageComments.$inferInsert;
export type PageCollabStateRow = typeof pageCollabStates.$inferSelect;
export type PageUnsavedTextRow = typeof pageUnsavedTexts.$inferSelect;
export type SkillRevisionRow = typeof skillRevisions.$inferSelect;
export type SpaceMemberRow = typeof spaceMembers.$inferSelect;

export const presenceMode = pgEnum('presence_mode', ['viewing', 'editing']);

/**
 * Where each person is in the wiki right now, as their open tab last reported
 * it. One row per person per organization, overwritten every half minute while
 * the tab is visible; a row older than a couple of minutes means gone. Agents
 * need no row: every request their token makes is already in the audit log.
 */
export const presenceHeartbeats = pgTable(
  'presence_heartbeats',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    pageId: uuid('page_id').references((): AnyPgColumn => pages.id, { onDelete: 'set null' }),
    mode: presenceMode('mode').notNull().default('viewing'),
    /**
     * The browser said it is driven by automation (`navigator.webdriver`): an
     * agent working through a person's session. Only a hint — an automation
     * that hides it is not detected.
     */
    automated: boolean('automated').notNull().default(false),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId] }),
    index('presence_heartbeats_seen_idx').on(table.workspaceId, table.seenAt),
  ],
);

export const devReleaseState = pgEnum('dev_release_state', ['planned', 'shipped']);

/**
 * A release a space is heading for: the streams that must be in it, and
 * whether each of them has reached the default branch yet. Shipping one
 * records when; what was in it stays attached.
 */
/** One stream as it stood when its release was marked shipped. */
export interface DevShippedItem {
  stream_id: string;
  title: string;
  branch: string | null;
  commit: string | null;
  issue_keys: string[];
  /** False for a stream the release went out without. */
  included: boolean;
}

export const devReleases = pgTable(
  'dev_releases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    spaceId: uuid('space_id')
      .notNull()
      .references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
    /** As the team names it: `2.4.0`, `October`. Unique in its space. */
    name: text('name').notNull(),
    state: devReleaseState('state').notNull().default('planned'),
    /** The day it is meant to go out, if there is one. */
    dueOn: text('due_on'),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    shippedAt: timestamp('shipped_at', { withTimezone: true }),
    /** The person who marked it shipped, and why it went out incomplete if it did. */
    shippedBy: text('shipped_by'),
    shipReason: text('ship_reason').notNull().default(''),
    /** What went out, as it stood then. Null before shipping, and for releases shipped before this column. */
    shippedItems: jsonb('shipped_items').$type<DevShippedItem[]>(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  },
  (table) => [uniqueIndex('dev_releases_space_name_key').on(table.spaceId, sql`lower(${table.name})`)],
);

export interface DevStreamBranch {
  commit: string;
  committed_at: string;
  subject: string;
  ahead: number;
  behind: number;
  merged: boolean;
  /** False once the branch is no longer in the repository. */
  present: boolean;
  default_branch: string;
  synced_at: string;
}

export const devStreamState = pgEnum('dev_stream_state', ['planned', 'active', 'review', 'merged', 'paused', 'dropped']);

/**
 * A line of development in a space — usually one git branch: what it is for,
 * how far it has got, which issues it carries, where its documentation lives.
 * The space's *Development* view is the list of these; its problems are the
 * discussions attached to it, and their decisions land under `docsPageId` so
 * they outlive the threads.
 */
export const devStreams = pgTable(
  'dev_streams',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    spaceId: uuid('space_id')
      .notNull()
      .references((): AnyPgColumn => spaces.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    /** The git branch, when the stream is one. Unique in its space. */
    ref: text('ref'),
    state: devStreamState('state').notNull().default('active'),
    /** Where it is heading and why, in Markdown. */
    goal: text('goal').notNull().default(''),
    /** Issue keys the stream carries besides those in its branch name. */
    issueKeys: text('issue_keys').array().notNull().default(sql`'{}'::text[]`),
    /** The release it is meant to ship in, if decided. */
    releaseId: uuid('release_id').references((): AnyPgColumn => devReleases.id, { onDelete: 'set null' }),
    /** The page its documentation and decisions live under. */
    docsPageId: uuid('docs_page_id').references((): AnyPgColumn => pages.id, { onDelete: 'set null' }),
    createdByType: actorType('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    /** When it was seen merged into the repository's default branch, or marked so. */
    mergedAt: timestamp('merged_at', { withTimezone: true }),
    /** The branch as the last repository sync saw it; null before one, or with no branch. */
    branch: jsonb('branch').$type<DevStreamBranch | null>(),
  },
  (table) => [
    index('dev_streams_space_idx').on(table.spaceId, table.state, table.updatedAt),
    uniqueIndex('dev_streams_space_ref_key')
      .on(table.spaceId, table.ref)
      .where(sql`${table.ref} is not null`),
  ],
);
