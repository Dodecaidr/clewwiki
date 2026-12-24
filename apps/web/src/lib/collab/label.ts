/** What a page edited in the browser is held under; the names of the people follow it. */
export const LIVE_SESSION = 'Live session';

/** Whether a claim belongs to people editing in the browser rather than to one holder. */
export const isLiveSession = (label: string): boolean => label.startsWith(LIVE_SESSION);

/** The names alone: the prefix is for the audit log, not for a reader. */
export const holderName = (label: string): string => label.replace(`${LIVE_SESSION}: `, '');
