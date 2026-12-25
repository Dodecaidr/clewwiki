'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

import { CopyBlock } from '@/components/copy-block';
import { Button, buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/field';

import { confirmTwoStepAction, renewCodesAction, startTwoStepAction, stopTwoStepAction } from './actions';
import type { AccountFormState, TwoStepFormState } from './actions';

const initialState: TwoStepFormState = {};

function ErrorLine({ state }: { state: AccountFormState }) {
  const t = useTranslations('members');
  // A wrong password is said under the password.
  return state.error && state.error !== 'currentPassword' ? <Alert tone="error">{t(`error_${state.error}`)}</Alert> : null;
}

function PasswordField({ id, state }: { id: string; state: AccountFormState }) {
  const t = useTranslations('account');
  const tm = useTranslations('members');
  return (
    <Field
      label={t('currentPassword')}
      htmlFor={id}
      error={state.error === 'currentPassword' ? tm('error_currentPassword') : undefined}
    >
      <Input id={id} name="password" type="password" required autoComplete="current-password" />
    </Field>
  );
}

/** The backup codes, to be taken away: copied, or saved as a file made in this page. */
function BackupCodes({ codes, email }: { codes: string[]; email: string }) {
  const t = useTranslations('account');
  const save = () => {
    const text = `${t('twoStepFileTitle')}\n${window.location.origin}\n${email}\n\n${codes.join('\n')}\n`;
    const address = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = address;
    link.download = 'clewwiki-backup-codes.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(address), 1000);
  };
  return (
    <div className="grid justify-items-start gap-3">
      <CopyBlock code={codes.join('\n')} label={t('twoStepCodesLabel')} className="w-full max-w-xs" />
      <Button variant="outline" size="sm" onClick={save}>
        {t('twoStepDownload')}
      </Button>
    </div>
  );
}

/** Where the apps are. Plain links: nothing is loaded from the stores, and they are not told where from. */
const APPS = [
  {
    name: 'Google Authenticator',
    stores: [
      ['App Store', 'https://apps.apple.com/app/id388497605'],
      ['Google Play', 'https://play.google.com/store/apps/details?id=com.google.android.apps.authenticator2'],
      ['RuStore', 'https://www.rustore.ru/catalog/app/com.google.android.apps.authenticator2'],
    ],
  },
  {
    name: '2FAS',
    stores: [
      ['Google Play', 'https://play.google.com/store/apps/details?id=com.twofasapp'],
      ['RuStore', 'https://www.rustore.ru/catalog/app/com.twofasapp'],
    ],
  },
  {
    name: 'Aegis',
    stores: [
      ['Google Play', 'https://play.google.com/store/apps/details?id=com.beemdevelopment.aegis'],
      ['RuStore', 'https://www.rustore.ru/catalog/app/com.beemdevelopment.aegis'],
    ],
  },
] as const;

const box = 'border-y border-border py-3';
const STEPS = 4;

/**
 * Password, then four steps one at a time: an app, this wiki in it, the backup
 * codes, a code from the app. Only the last one switches it on. Going back and
 * forth keeps the same secret; leaving and starting again makes another.
 */
export function TwoStepSetup({ email }: { email: string }) {
  const t = useTranslations('account');
  const tc = useTranslations('common');
  const [setup, start, starting] = useActionState(startTwoStepAction, initialState);
  const [state, confirm, confirming] = useActionState(confirmTwoStepAction, initialState);
  const [step, setStep] = useState(1);
  const [saved, setSaved] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const begun = setup.setup !== undefined;

  // The step that has just appeared is where the reader is now.
  useEffect(() => {
    if (begun) heading.current?.focus();
  }, [begun, step]);

  if (!setup.setup) {
    return (
      <form action={start} className="grid max-w-md gap-4">
        <p className="text-sm">{t('twoStepNeed')}</p>
        <ErrorLine state={setup} />
        <PasswordField id="two-step-password" state={setup} />
        <div>
          <Button type="submit" disabled={starting}>
            {starting ? tc('loading') : t('twoStepStart')}
          </Button>
        </div>
      </form>
    );
  }

  const { uri, secret, backupCodes, qr } = setup.setup;
  const picture = (
    <svg
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      role="img"
      aria-label={t('twoStepQr')}
      shapeRendering="crispEdges"
      className="size-52 border border-border"
    >
      <rect width="100%" height="100%" fill="#fff" />
      <path d={qr.path} fill="#000" />
    </svg>
  );
  const key = <CopyBlock code={secret} label={t('twoStepSecret')} className="max-w-md" wrap />;
  const titles = [t('twoStep1'), t('twoStep2'), t('twoStep3'), t('twoStep4')];
  const back = (
    <Button variant="ghost" onClick={() => setStep(step - 1)}>
      {t('twoStepBack')}
    </Button>
  );

  return (
    <div className="grid max-w-2xl gap-4">
      <div className="grid gap-1">
        <p className="text-sm text-muted-foreground">{t('twoStepProgress', { step, total: STEPS })}</p>
        <h3 ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">
          {titles[step - 1]}
        </h3>
      </div>

      {step === 1 ? (
        <>
          <p>{t('twoStepWhat')}</p>
          <ul className="grid list-disc gap-1.5 pl-5">
            <li>{t('twoStepApple')}</li>
            <li>{t('twoStepAndroid')}</li>
            <li>{t('twoStepOthers')}</li>
          </ul>
          <details className={box}>
            <summary className="cursor-pointer font-semibold">{t('twoStepStores')}</summary>
            <ul className="mt-3 grid gap-2">
              {APPS.map((app) => (
                <li key={app.name} className="flex flex-wrap gap-x-3 gap-y-1">
                  <span>{app.name}:</span>
                  {app.stores.map(([store, href]) => (
                    <a key={store} href={href} target="_blank" rel="noreferrer" className="tlink">
                      {store}
                    </a>
                  ))}
                </li>
              ))}
            </ul>
          </details>
          <div>
            <Button onClick={() => setStep(2)}>{t('twoStepHaveApp')}</Button>
          </div>
        </>
      ) : null}

      {step === 2 ? (
        <>
          {/* With a mouse the app is on another device, so it can scan. On a phone it is on this one. */}
          <div className="grid gap-3 pointer-coarse:hidden max-sm:hidden">
            <p>{t('twoStepScan')}</p>
            {picture}
            <details className={box}>
              <summary className="cursor-pointer font-semibold">{t('twoStepNoScan')}</summary>
              <div className="mt-3 grid gap-3">
                <p>{t('twoStepManual')}</p>
                {key}
                <a href={uri} className="tlink">
                  {t('twoStepOpenHere')}
                </a>
              </div>
            </details>
          </div>
          <div className="hidden gap-3 pointer-coarse:grid max-sm:grid">
            <p>{t('twoStepSamePhone')}</p>
            <a href={uri} className={buttonVariants({ className: 'h-11 justify-self-start' })}>
              {t('twoStepOpenApp')}
            </a>
            <p>{t('twoStepNotOpened')}</p>
            {key}
            <details className={box}>
              <summary className="cursor-pointer font-semibold">{t('twoStepOtherDevice')}</summary>
              <div className="mt-3">{picture}</div>
            </details>
          </div>
          <p className="text-sm text-muted-foreground">{t('twoStepKeepOpen')}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setStep(3)}>{t('twoStepAdded')}</Button>
            {back}
          </div>
        </>
      ) : null}

      {step === 3 ? (
        <>
          <p>{t('twoStepCodes')}</p>
          <BackupCodes codes={backupCodes} email={email} />
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={saved}
              aria-describedby={unsaved ? 'two-step-unsaved' : undefined}
              onChange={(event) => {
                setSaved(event.target.checked);
                setUnsaved(false);
              }}
              className="mt-0.5 size-4 shrink-0"
            />
            <span>{t('twoStepSavedCodes')}</span>
          </label>
          {unsaved ? (
            <p id="two-step-unsaved" role="alert" className="text-destructive">
              {t('twoStepSaveFirst')}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => (saved ? setStep(4) : setUnsaved(true))}>{t('twoStepNext')}</Button>
            {back}
          </div>
        </>
      ) : null}

      {step === 4 ? (
        <form action={confirm} className="grid gap-4">
          <p>{t('twoStepFind')}</p>
          {state.error === 'code' ? null : <ErrorLine state={state} />}
          <Field label={t('twoStepCode')} htmlFor="two-step-code" hint={t('twoStepCodeHint')} error={state.error === 'code' ? t('twoStepWrong') : undefined}>
            <Input
              id="two-step-code"
              name="code"
              required
              inputMode="numeric"
              pattern="\s*(\d\s*){6}"
              title={t('twoStepSixDigits')}
              maxLength={16}
              autoComplete="one-time-code"
              className="max-w-40 font-mono"
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={confirming}>
              {confirming ? tc('loading') : t('twoStepConfirm')}
            </Button>
            {back}
          </div>
        </form>
      ) : null}
    </div>
  );
}

export function TwoStepManage({ email }: { email: string }) {
  const t = useTranslations('account');
  const [codes, renew, renewing] = useActionState(renewCodesAction, initialState);
  const [stop, stopAction, stopping] = useActionState(stopTwoStepAction, initialState);
  return (
    <div className="grid">
      {codes.backupCodes ? (
        <div className="mb-6 grid gap-3">
          <p>{t('twoStepCodes')}</p>
          <BackupCodes codes={codes.backupCodes} email={email} />
        </div>
      ) : null}
      <details className="border-t border-border py-3.5 last:border-b">
        <summary className="cursor-pointer font-semibold">{t('twoStepNewPhone')}</summary>
        <p className="mt-3 text-sm text-muted-foreground">{t('twoStepNewPhoneHint')}</p>
      </details>
      <details className="border-t border-border py-3.5 last:border-b" open={Boolean(codes.error)}>
        <summary className="cursor-pointer font-semibold">{t('twoStepRenew')}</summary>
        <form action={renew} className="mt-4 grid gap-4">
          <p className="text-sm text-muted-foreground">{t('twoStepRenewHint')}</p>
          <ErrorLine state={codes} />
          <PasswordField id="two-step-renew" state={codes} />
          <div>
            <Button type="submit" variant="outline" disabled={renewing}>
              {t('twoStepRenew')}
            </Button>
          </div>
        </form>
      </details>
      <details className="border-t border-border py-3.5 last:border-b" open={Boolean(stop.error)}>
        <summary className="cursor-pointer font-semibold">{t('twoStepStop')}</summary>
        <form action={stopAction} className="mt-4 grid gap-4">
          <ErrorLine state={stop} />
          <PasswordField id="two-step-stop" state={stop} />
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
