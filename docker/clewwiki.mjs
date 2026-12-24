#!/usr/bin/env node
/**
 * Commands for whoever runs the server, run inside the container:
 *
 *   docker compose exec web clewwiki reset-password you@example.com
 *
 * They talk to the database and to nothing else, so they work when nobody can
 * sign in. Being able to run them is the proof of who you are — the same trust
 * the setup token rests on.
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * The database driver, from the server bundle in the image or from the
 * workspace in a checkout. By file: the bundle carries only the modules the
 * server imports, so the package's other entry points are not there.
 */
async function loadDriver() {
  const store = path.join(root, 'node_modules', '.pnpm');
  const bundled = existsSync(store) ? readdirSync(store).find((name) => name.startsWith('postgres@')) : undefined;
  const folder = bundled
    ? path.join(store, bundled, 'node_modules', 'postgres')
    : path.join(root, '..', 'packages', 'db', 'node_modules', 'postgres');
  return (await import(pathToFileURL(path.join(folder, 'src', 'index.js')).href)).default;
}

class Refusal extends Error {}

const LINK_TTL_MS = 60 * 60 * 1000;

async function resetPassword(sql, [rawEmail]) {
  const email = (rawEmail ?? '').trim().toLowerCase();
  if (email === '') throw new Refusal('Whose? clewwiki reset-password you@example.com');

  const [account] = await sql`
    select u.id, u.email, u.name,
      (select m.workspace_id from memberships m where m.user_id = u.id order by m.created_at limit 1) as workspace_id,
      (select w.id from workspaces w order by w.created_at limit 1) as fallback_id
    from "user" u where lower(u.email) = ${email} limit 1`;
  if (!account) throw new Refusal(`There is no account with the address ${email}.`);
  const workspaceId = account.workspace_id ?? account.fallback_id;

  // The same shape as a link made on Members: see lib/members/account.ts.
  const prefix = randomBytes(6).toString('base64url');
  const secret = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + LINK_TTL_MS);
  await sql.begin(async (tx) => {
    await tx`
      update password_resets set revoked_at = now()
      where user_id = ${account.id} and used_at is null and revoked_at is null`;
    await tx`
      insert into password_resets (workspace_id, user_id, prefix, token_hash, origin, expires_at)
      values (${workspaceId}, ${account.id}, ${prefix}, ${createHash('sha256').update(secret).digest('hex')}, 'operator', ${expiresAt})`;
    await tx`
      insert into audit_log (workspace_id, actor_type, actor_id, action, target, metadata)
      values (${workspaceId}, 'user', 'operator', 'password_reset.created', ${account.id}, ${tx.json({ by: 'server command' })})`;
  });

  const base = (process.env.APP_BASE_URL || process.env.BETTER_AUTH_URL || 'http://localhost:3000').replace(/\/+$/, '');
  console.log(`A link to choose a new password for ${account.name} <${account.email}>.`);
  console.log('It works once, for one hour, and replaces any earlier link.\n');
  console.log(`${base}/reset/cwr_${prefix}.${secret}`);
}

async function disableTwoStep(sql, [rawEmail]) {
  const email = (rawEmail ?? '').trim().toLowerCase();
  if (email === '') throw new Refusal('Whose? clewwiki disable-2fa you@example.com');
  const [account] = await sql`
    select u.id, u.email, u.two_factor_enabled as enabled,
      coalesce((select m.workspace_id from memberships m where m.user_id = u.id order by m.created_at limit 1),
        (select w.id from workspaces w order by w.created_at limit 1)) as workspace_id
    from "user" u where lower(u.email) = ${email} limit 1`;
  if (!account) throw new Refusal(`There is no account with the address ${email}.`);
  if (!account.enabled) {
    console.log(`${account.email} signs in with a password only; there is nothing to turn off.`);
    return;
  }
  await sql.begin(async (tx) => {
    await tx`update "user" set two_factor_enabled = false where id = ${account.id}`;
    await tx`delete from two_factor where user_id = ${account.id}`;
    await tx`delete from verification where value = ${account.id} and identifier like 'trust-device-%'`;
    await tx`
      insert into audit_log (workspace_id, actor_type, actor_id, action, target, metadata)
      values (${account.workspace_id}, 'user', 'operator', 'two_factor.removed', ${account.id}, ${tx.json({ by: 'server command' })})`;
  });
  console.log(`${account.email} now signs in with a password only. Set the second step up again in the account settings.`);
}

/** Hands the server itself to somebody: Server status and Organizations are for instance administrators. */
async function instanceAdmin(sql, args) {
  const remove = args.includes('--remove');
  const email = (args.find((arg) => !arg.startsWith('--')) ?? '').trim().toLowerCase();
  const unknown = args.find((arg) => arg.startsWith('--') && arg !== '--remove');
  if (unknown) throw new Refusal(`Unknown option ${unknown}. The only one is --remove.`);
  if (email === '') throw new Refusal('Whom? clewwiki instance-admin you@example.com');
  if (args.filter((arg) => !arg.startsWith('--')).length > 1) throw new Refusal('One address at a time.');
  const [account] = await sql`
    select u.id, u.email,
      coalesce((select m.workspace_id from memberships m where m.user_id = u.id order by m.created_at limit 1),
        (select w.id from workspaces w order by w.created_at limit 1)) as workspace_id
    from "user" u where lower(u.email) = ${email} limit 1`;
  if (!account) throw new Refusal(`There is no account with the address ${email}.`);
  await sql.begin(async (tx) => {
    // One at a time, so that two removals cannot leave the server with nobody.
    await tx`lock table instance_admins in share row exclusive mode`;
    const holders = await tx`select user_id from instance_admins`;
    const holds = holders.some((row) => row.user_id === account.id);
    if (holds !== remove) {
      console.log(`${account.email} ${holds ? 'already runs' : 'does not run'} this server. Nothing has been changed.`);
      return;
    }
    if (remove && holders.length === 1) {
      throw new Refusal(`${account.email} is the only one who runs this server. Name somebody else first.`);
    }
    if (remove) await tx`delete from instance_admins where user_id = ${account.id}`;
    else await tx`insert into instance_admins (user_id) values (${account.id})`;
    await tx`
      insert into audit_log (workspace_id, actor_type, actor_id, action, target, metadata)
      values (${account.workspace_id}, 'user', 'operator', ${remove ? 'instance_admin.removed' : 'instance_admin.added'}, ${account.id}, ${tx.json({ by: 'server command' })})`;
    console.log(
      remove
        ? `${account.email} no longer runs this server.`
        : `${account.email} now runs this server: they see Server status and can create organizations.`,
    );
  });
}

/**
 * Before going back to 0.9.0 or earlier. That code reads this database, but not
 * the columns that narrow what somebody may do, so under it some people and
 * agents could do more than they can now. This takes those rights away first:
 *
 *  - a writer whose named role does not delete becomes a reader;
 *  - a space somebody only reads is restricted to the others;
 *  - a token of somebody who is not an administrator is revoked.
 *
 * Nothing changes without `--yes`. What each space and person had is kept in the
 * audit log, because coming back to the newer version does not restore it.
 */
async function preRollback(sql, args) {
  const apply = args.includes('--yes');
  const unknown = args.find((arg) => arg !== '--yes');
  if (unknown) throw new Refusal(`Unknown option ${unknown}. The only one is --yes.`);

  await sql.begin(async (tx) => {
    // The same locks the members screens take, so nobody is given a role halfway through.
    const people = await tx`
      select m.workspace_id, m.user_id, m.role, m.can_delete, u.name, u.email, u.two_factor_enabled as two_step
      from memberships m join "user" u on u.id = m.user_id
      order by u.email for update of m`;
    const spaces = await tx`
      select id, workspace_id, key, restricted, default_role from spaces order by workspace_id, key for update`;
    const listed = await tx`select space_id, user_id, role from space_members for update`;
    const workspaces = new Map((await tx`select id, name from workspaces`).map((row) => [row.id, row.name]));
    const record = (workspaceId, target, metadata) => tx`
      insert into audit_log (workspace_id, actor_type, actor_id, action, target, metadata)
      values (${workspaceId}, 'user', 'operator', 'rollback.narrowed', ${target}, ${tx.json({ by: 'server command', ...metadata })})`;
    const lines = [];

    for (const person of people) {
      if (person.role !== 'editor' || person.can_delete) continue;
      lines.push(`${person.name} <${person.email}> becomes a reader: the older version would let them delete.`);
      if (apply) {
        await tx`
          update memberships set role = 'viewer', can_create_spaces = false
          where workspace_id = ${person.workspace_id} and user_id = ${person.user_id}`;
        await record(person.workspace_id, person.user_id, { role: { from: 'editor', to: 'viewer' } });
      }
      person.role = 'viewer';
    }
    const invited = await tx`
      select i.id, i.email, i.workspace_id from invitations i join custom_roles r on r.id = i.custom_role_id
      where i.role = 'editor' and not r.can_delete and i.accepted_at is null and i.revoked_at is null`;
    for (const row of invited) {
      lines.push(`The invitation of ${row.email} becomes one for a reader, for the same reason.`);
      if (apply) {
        await tx`update invitations set role = 'viewer' where id = ${row.id}`;
        await record(row.workspace_id, row.id, { invitation: true, role: { from: 'editor', to: 'viewer' } });
      }
    }

    for (const space of spaces) {
      const roles = new Map(listed.filter((row) => row.space_id === space.id).map((row) => [row.user_id, row.role]));
      const seeing = people.filter(
        (person) =>
          person.workspace_id === space.workspace_id &&
          person.role !== 'admin' &&
          (!space.restricted || roles.has(person.user_id)),
      );
      // The older version lets every writer who sees a space write in it.
      const reading = seeing.filter(
        (person) => person.role === 'editor' && (roles.get(person.user_id) ?? space.default_role) === 'viewer',
      );
      if (reading.length === 0) continue;
      const staying = seeing.filter((person) => !reading.includes(person));
      const names = reading.map((person) => person.name).join(', ');
      lines.push(
        `Space ${space.key} of ${workspaces.get(space.workspace_id)} is hidden from ${names}, who may only read it; ` +
          `it stays open to administrators and ${staying.length} other(s).`,
      );
      if (apply) {
        await tx`update spaces set restricted = true where id = ${space.id}`;
        await tx`delete from space_members where space_id = ${space.id} and user_id in ${tx(reading.map((person) => person.user_id))}`;
        for (const person of staying) {
          if (roles.has(person.user_id)) continue;
          await tx`
            insert into space_members (space_id, user_id, workspace_id, added_by, role)
            values (${space.id}, ${person.user_id}, ${space.workspace_id}, 'operator', ${person.role === 'editor' ? 'editor' : 'viewer'})`;
        }
        await record(space.workspace_id, space.id, {
          space: space.key,
          before: { restricted: space.restricted, default_role: space.default_role, members: Object.fromEntries(roles) },
          hidden_from: reading.map((person) => person.user_id),
        });
      }
    }

    const tokens = await tx`
      select t.id, t.name, t.workspace_id from agent_tokens t
      left join memberships m on m.user_id = t.owner_id and m.workspace_id = t.workspace_id
      where t.binding = 'owner' and t.revoked_at is null and (t.expires_at is null or t.expires_at > now())
        and m.role is distinct from 'admin'
      order by t.name for update of t`;
    for (const token of tokens) {
      lines.push(`The agent token "${token.name}" is revoked: the older version does not hold it to what its owner may do.`);
      if (apply) {
        await tx`update agent_tokens set revoked_at = now() where id = ${token.id}`;
        await record(token.workspace_id, token.id, { token: token.name, revoked: true });
      }
    }

    console.log(lines.length === 0 ? 'Nobody would gain any rights under 0.9.0.' : lines.join('\n'));

    const [left] = await tx`
      select
        (select count(*)::int from pages where archived_at is not null and deleted_at is null) as archived,
        (select count(*)::int from page_files where deleted_at is not null and page_id is not null) as trashed,
        (select count(*)::int from page_files where space_id is not null) as own,
        (select count(*)::int from dev_releases where cancelled_at is not null) as cancelled,
        (select count(distinct skill_id)::int from skill_files) as skills`;
    const steps = people.filter((person) => person.two_step).length;
    const notes = [
      left.archived > 0 && `${left.archived} archived page(s) are back in the page tree and can be edited.`,
      left.trashed > 0 && `${left.trashed} deleted file(s) are shown on their pages again.`,
      left.own > 0 && `${left.own} file(s) that belong to a space cannot be opened. They are kept.`,
      left.cancelled > 0 && `${left.cancelled} cancelled release(s) are shown as planned.`,
      left.skills > 0 && `${left.skills} skill(s) are installed without their files. The files are kept.`,
      steps > 0 && `${steps} account(s) with two-step sign-in are opened by the password alone.`,
      ['off', 'false'].includes((process.env.PASSWORD_SIGN_IN ?? '').trim().toLowerCase()) && 'Signing in with a password works again, although PASSWORD_SIGN_IN is off.',
      'Search in languages other than English finds less.',
    ].filter(Boolean);
    console.log(`\nWhat this command does not change. Under 0.9.0:\n${notes.map((note) => `  - ${note}`).join('\n')}`);
  });

  console.log(
    apply
      ? '\nDone. Start the older version now; until then new rights can still be given.'
      : '\nNothing has been changed. Run it again with --yes to do this.',
  );
}

const COMMANDS = {
  'reset-password': resetPassword,
  'disable-2fa': disableTwoStep,
  'instance-admin': instanceAdmin,
  'pre-rollback': preRollback,
};

const [name, ...args] = process.argv.slice(2);
const command = Object.hasOwn(COMMANDS, name ?? '') ? COMMANDS[name] : null;
if (!command) {
  console.error('Usage:\n  clewwiki reset-password <email>   print a link to choose a new password\n  clewwiki disable-2fa <email>      turn off the second step of signing in\n  clewwiki instance-admin <email> [--remove]\n                                    give somebody the server itself, or take it away\n  clewwiki pre-rollback [--yes]     take away rights that 0.9.0 would widen, before going back to it');
  process.exit(name === undefined || name === 'help' || name === '--help' ? 0 : 2);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Run this inside the web container.');
  process.exit(1);
}

const sql = (await loadDriver())(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => undefined });
try {
  await command(sql, args);
} catch (error) {
  console.error(error instanceof Refusal ? error.message : `The command failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
