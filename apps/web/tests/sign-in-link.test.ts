import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const path = vi.hoisted(() => ({ current: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => path.current }));

import { SignInLink } from '../src/components/sign-in-link';

describe('the sign-in button of the header', () => {
  const html = () => renderToStaticMarkup(createElement(SignInLink, { label: 'Sign in' }));
  beforeEach(() => {
    path.current = '/';
  });

  it.each(['/', '/about', '/forgot', '/login/code', '/o/default/register'])('leads to the form from %s', (current) => {
    path.current = current;
    expect(html()).toContain('href="/login"');
  });

  it('is not shown on the form itself, where a click would do nothing', () => {
    path.current = '/login';
    expect(html()).toBe('');
  });
});
