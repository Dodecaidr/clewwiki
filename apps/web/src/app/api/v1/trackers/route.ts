import { apiJson } from '@/lib/api-response';
import { authorizePagesRequest, READ_SCOPES } from '@/lib/pages-api';
import { readableTrackers } from '@/lib/trackers/service';
import { readTrackers } from '@/lib/trackers/settings';

export const dynamic = 'force-dynamic';

/** The organization's linked trackers: names, addresses, project keys, whether issues can be read. No secret. */
export async function GET(request: Request) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;
  const readable = await readableTrackers(auth.identity.workspace);
  return apiJson(
    {
      trackers: readTrackers(auth.identity.workspace).map((tracker) => ({
        id: tracker.id,
        name: tracker.name,
        kind: tracker.kind,
        base_url: tracker.base_url,
        projects: tracker.projects,
        readable: readable.includes(tracker),
      })),
    },
    auth.headers,
  );
}
