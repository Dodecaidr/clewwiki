'use client';

import { useTranslations } from 'next-intl';

import { deleteImageAction } from '@/app/pages/image-actions';
import { ConfirmAction } from '@/components/confirm-action';
import { Section } from '@/components/ui/section';

export interface ImagePanelItem {
  imageId: string;
  url: string;
  /** Ready-made: type, size, who and when. */
  caption: string;
  /** False when the current text of the page no longer shows it. */
  inUse: boolean;
}

/**
 * The images uploaded into a page, with the one thing a person needs to be able
 * to do about them without an API client: take down the screenshot that should
 * not have been uploaded. Collapsed by default — it is housekeeping, not content.
 */
export function ImagePanel({
  images,
  readOnly = false,
}: {
  images: ImagePanelItem[];
  /** True for a viewer: the images are listed, and none can be removed. */
  readOnly?: boolean;
}) {
  const t = useTranslations('pageImages');
  if (images.length === 0) return null;
  return (
    <Section title={t('heading')} note={<p>{t('intro')}</p>}>
      <details>
        <summary className="tlink inline-block cursor-pointer list-none">{t('show', { count: images.length })}</summary>
        <ul className="rows mt-4">
          {images.map((image) => (
            <li key={image.imageId} className="row">
              <div className="flex min-w-0 flex-wrap items-center gap-4">
                <a href={image.url} target="_blank" rel="noreferrer" className="shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element -- served by this instance behind a session; the optimizer could not fetch it */}
                  <img src={image.url} alt="" loading="lazy" className="h-16 w-24 border border-border bg-secondary object-contain" />
                </a>
                <div className="grid min-w-0 gap-1 text-sm">
                  <span className="text-muted-foreground">{image.caption}</span>
                  {image.inUse ? null : <span className="font-semibold">{t('unused')}</span>}
                </div>
              </div>
              {readOnly ? null : (
                <ConfirmAction
                  action={deleteImageAction}
                  fields={{ imageId: image.imageId }}
                  label={t('remove')}
                  accessibleLabel={`${t('remove')}: ${image.caption}`}
                  title={t('removeAsk')}
                  description={t('removeWhat')}
                  destructive
                  problem={(state) => (state.error ? t(state.error === 'not_found' ? 'errorNotFound' : 'errorGeneric') : null)}
                />
              )}
            </li>
          ))}
        </ul>
      </details>
    </Section>
  );
}
