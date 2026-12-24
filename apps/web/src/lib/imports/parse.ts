import 'server-only';

import {
  importFromConfluence,
  importFromMarkdownZip,
  importFromNotionZip,
  importFromPdf,
} from '@clewwiki/import';
import type {
  ConfluenceDeployment,
  ImportLimits,
  ImportParseResult,
  PdfSplitMode,
} from '@clewwiki/import';

import { bounded, FILE_LIMIT_MS, TooSlowError } from '../bounded';
import { getImportConfluencePrivateHosts } from '../env';
import { PageServiceError } from '../pages/errors';
import { createImportFileSink } from './files';
import type { ImportContext } from './service';

/**
 * Turning what arrived on the request into a call on one of the four adapters.
 *
 * This is where the credential rule is enforced in code rather than by
 * convention: the Confluence e-mail and API token exist as fields of
 * `ConfluenceRequest`, they are handed to the adapter, and they go out of scope
 * when the request ends. Nothing on this path writes them anywhere — not to the
 * import row, not to the audit log, not to a log line. The `params` the adapter
 * returns is what gets stored, and it carries the site address and the space
 * key only.
 */

export type ImportRequest =
  | ConfluenceRequest
  | { source: 'notion'; zip: Uint8Array }
  | { source: 'markdown'; zip: Uint8Array }
  | { source: 'pdf'; pdf: Uint8Array; filename: string; split: PdfSplitMode };

export interface ConfluenceRequest {
  source: 'confluence';
  /** `cloud` for an atlassian.net site, `datacenter` for a Server or Data Center. */
  deployment: ConfluenceDeployment;
  baseUrl: string;
  spaceKey: string;
  /**
   * The Atlassian account e-mail, or a Data Center username. Empty with an
   * empty token means a Data Center space read anonymously. Used for this run
   * and then dropped. Never stored.
   */
  email: string;
  /** Used for this run and then dropped. Never stored. */
  apiToken: string;
}

/** An archive is read in one go, and nobody else is served meanwhile. */
function inTime<T>(run: () => T): T {
  try {
    return bounded(FILE_LIMIT_MS, run);
  } catch (error) {
    if (!(error instanceof TooSlowError)) throw error;
    throw new PageServiceError('validation', 'The archive takes the server too long to read. Split it and import the parts');
  }
}

export function parseImport(
  request: ImportRequest,
): (limits: ImportLimits, context: ImportContext) => Promise<ImportParseResult> {
  return async (limits, context) => {
    switch (request.source) {
      case 'confluence':
        return importFromConfluence({
          credentials: {
            baseUrl: request.baseUrl,
            email: request.email,
            apiToken: request.apiToken,
            deployment: request.deployment,
          },
          spaceKey: request.spaceKey,
          limits,
          // Read here rather than passed in: which hosts on a private network
          // may be reached is the operator's setting, not the caller's.
          client: { privateHosts: getImportConfluencePrivateHosts() },
          // The page's other attachments, with their history, when this
          // instance takes files at all.
          files: createImportFileSink({ workspaceId: context.workspaceId, importId: context.importId }),
        });
      case 'notion':
        return inTime(() => importFromNotionZip({ zip: request.zip, limits }));
      case 'markdown':
        return inTime(() => importFromMarkdownZip({ zip: request.zip, limits }));
      case 'pdf':
        return importFromPdf({
          pdf: request.pdf,
          documentTitle: request.filename,
          split: request.split,
          limits,
        });
    }
  };
}

/** Refuses an upload past the limit before any adapter is asked to read it. */
export function assertUploadSize(bytes: number, limits: ImportLimits): void {
  if (bytes === 0) {
    throw new PageServiceError('validation', 'The uploaded file is empty');
  }
  if (bytes > limits.uploadBytes) {
    throw new PageServiceError(
      'validation',
      `The upload is larger than the ${Math.round(limits.uploadBytes / (1024 * 1024))} MB limit`,
      { bytes, limit: limits.uploadBytes },
    );
  }
}
