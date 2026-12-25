import { describe, expect, it } from 'vitest';

import { isUnspaced, unspacedWords } from '../src/scripts';

describe('writing without spaces', () => {
  it('is Chinese and Japanese, not Latin, Cyrillic or Korean', () => {
    expect(['環境はDocker', '部署', 'サーバー'].every(isUnspaced)).toBe(true);
    expect(['deploy', 'выкатка', '배포 절차', ''].some(isUnspaced)).toBe(false);
  });

  it('leaves the words that say what a phrase is about', () => {
    expect(unspacedWords('デプロイの手順')).toEqual(['デプロイ', '手順']);
    expect(unspacedWords('部署流程')).toEqual(['部署', '流程']);
    expect(unspacedWords('的')).toEqual(['的']);
  });
});
