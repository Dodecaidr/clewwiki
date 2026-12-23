'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';

import { CopyBlock } from '@/components/copy-block';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/field';

import { confirmTwoStepAction, renewCodesAction, startTwoStepAction, stopTwoStepAction } from './actions';
import type { AccountFormState, TwoStepFormState } from './actions';

const initialState: TwoStepFormState = {};

function ErrorLine({ state }: { state: AccountFormState }) {
  const t = useTranslations('members');
  return state.error ? <Alert tone="error">{t(`error_${state.error}`)}</Alert> : null;
}

function PasswordField({ id }: { id: string }) {
  const t = useTranslations('account');
  return (
    <Field label={t('currentPassword')} htmlFor={id}>
      <Input id={id} name="password" type="password" required autoComplete="current-password" />
    </Field>
  );
}

function BackupCodes({ codes }: { codes: string[] }) {
  const t = useTranslations('account');
  return (
    <div className="grid gap-2">
      <p className="text-sm">{t('twoStepCodes')}</p>
      <CopyBlock code={codes.join('\n')} label={t('twoStepCodesLabel')} className="max-w-xs" />
    </div>
  );
}

/** Password, then the QR code and the backup codes, then a code from the app. Only the last one switches it on. */
export function TwoStepSetup() {
  const t = useTranslations('account');
  const tc = useTranslations('common');
  const [setup, start, starting] = useActionState(startTwoStepAction, initialState);
  const [state, confirm, confirming] = useActionState(confirmTwoStepAction, initialState);

  if (!setup.setup) {
    return (
      <form action={start} className="grid gap-4">
        <ErrorLine state={setup} />
        <PasswordField id="two-step-password" />
        <div>
          <Button type="submit" disabled={starting}>
            {starting ? tc('loading') : t('twoStepStart')}
          </Button>
        </div>
      </form>
    );
  }

  const { uri, secret, backupCodes, qr } = setup.setup;
  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <p className="text-sm">{t('twoStepScan')}</p>
        <svg
          viewBox={`0 0 ${qr.size} ${qr.size}`}
          role="img"
          aria-label={t('twoStepQr')}
          shapeRendering="crispEdges"
          className="size-52 rounded-(--radius-base) border border-border"
        >
          <rect width="100%" height="100%" fill="#fff" />
          <path d={qr.path} fill="#000" />
        </svg>
        <p className="text-sm">
          <a href={uri} className="underline underline-offset-2">
            {t('twoStepOpenApp')}
          </a>
        </p>
        <CopyBlock code={secret} label={t('twoStepSecret')} className="max-w-md" wrap />
      </div>
      <BackupCodes codes={backupCodes} />
      <form action={confirm} className="grid gap-4">
        <ErrorLine state={state} />
        <Field label={t('twoStepCode')} htmlFor="two-step-code" hint={t('twoStepCodeHint')}>
          <Input
            id="two-step-code"
            name="code"
            required
            inputMode="numeric"
            maxLength={10}
            autoComplete="one-time-code"
            className="max-w-40 font-mono"
          />
        </Field>
        <div>
          <Button type="submit" disabled={confirming}>
            {confirming ? tc('loading') : t('twoStepConfirm')}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function TwoStepManage() {
  const t = useTranslations('account');
  const [codes, renew, renewing] = useActionState(renewCodesAction, initialState);
  const [stop, stopAction, stopping] = useActionState(stopTwoStepAction, initialState);
  return (
    <div className="grid gap-4">
      {codes.backupCodes ? <BackupCodes codes={codes.backupCodes} /> : null}
      <details className="rounded-(--radius-base) border border-border p-3" open={Boolean(codes.error)}>
        <summary className="cursor-pointer text-sm font-medium">{t('twoStepRenew')}</summary>
        <form action={renew} className="mt-4 grid gap-4">
          <p className="text-sm text-muted-foreground">{t('twoStepRenewHint')}</p>
          <ErrorLine state={codes} />
          <PasswordField id="two-step-renew" />
          <div>
            <Button type="submit" variant="outline" disabled={renewing}>
              {t('twoStepRenew')}
            </Button>
          </div>
        </form>
      </details>
      <details className="rounded-(--radius-base) border border-border p-3" open={Boolean(stop.error)}>
        <summary className="cursor-pointer text-sm font-medium">{t('twoStepStop')}</summary>
        <form action={stopAction} className="mt-4 grid gap-4">
          <ErrorLine state={stop} />
          <PasswordField id="two-step-stop" />
          <div>
            <Button type="submit" variant="outline" disabled={stopping}>
              {t('twoStepStop')}
            </Button>
          </div>
        </form>
      </details>
    </div>
  );
}
