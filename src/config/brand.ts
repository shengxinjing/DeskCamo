import { version as packageVersion } from '../../package.json';

export interface BrandLinkItem {
  id: string;
  label: string;
  url: string;
  /** Replace placeholder URLs with your real links before publishing. */
  isPlaceholder: boolean;
}

export type AuthorCardPreset = 'all' | 'cn' | 'global';
export type AuthorCardLocale = 'zh' | 'en';

export interface AuthorProfileLink {
  id: 'xiaohongshu' | 'bilibili' | 'github' | 'x' | 'youtube';
  labelZh: string;
  labelEn: string;
  badge: string;
  url: string;
  regions: readonly AuthorCardPreset[];
}

export const AUTHOR_PROFILE = {
  nameZh: '花果山大圣',
  nameEn: 'Dasheng',
  handle: 'shengxinjing',
  displayEn: 'Dasheng (@shengxinjing)',
  defaultBadgeZh: '大圣',
  defaultBadgeEn: 'DS',
  douyinHandle: 'itdasheng',
  douyinQrAsset: 'images/author-douyin-qr.png',
  links: [
    {
      id: 'xiaohongshu',
      labelZh: '小红书',
      labelEn: 'Xiaohongshu',
      badge: '红',
      url: 'https://www.xiaohongshu.com/user/profile/5c7f6b130000000016008ed7',
      regions: ['all', 'cn'],
    },
    {
      id: 'bilibili',
      labelZh: 'B 站（哔哩哔哩）',
      labelEn: 'Bilibili',
      badge: 'B',
      url: 'https://space.bilibili.com/26995758',
      regions: ['all', 'cn'],
    },
    {
      id: 'github',
      labelZh: 'GitHub',
      labelEn: 'GitHub',
      badge: 'GH',
      url: 'https://github.com/shengxinjing',
      regions: ['all', 'cn', 'global'],
    },
    {
      id: 'x',
      labelZh: 'X',
      labelEn: 'X',
      badge: 'X',
      url: 'https://x.com/shengxj1',
      regions: ['all', 'global'],
    },
    {
      id: 'youtube',
      labelZh: 'YouTube',
      labelEn: 'YouTube',
      badge: 'YT',
      url: 'https://www.youtube.com/@shengxj',
      regions: ['all', 'global'],
    },
  ] satisfies AuthorProfileLink[],
} as const;

export const BRAND_CONFIG = {
  name: 'DeskCamo',
  zhName: '工位迷彩服',
  version: packageVersion,
  taglineZh: '100% 免费开源 · 零接口纯本地',
  taglineEn: '100% Free & Open Source · Zero-API Local Only',
  followButtonLabelZh: '关于作者',
  followButtonCompactLabelZh: '作者',
  followBarLabelZh: '免费开源 · 关注作者 花果山大圣',
  followBarLabelEn: 'Free & OSS · Follow @shengxinjing',
  followBarTitleZh:
    '关于作者 · 花果山大圣（小红书 / B 站 / GitHub / X / YouTube / 抖音 itdasheng）',
  skinLabels: {
    ide: 'Dark IDE',
    sheet: 'Cloud Sheet',
  },
  links: [
    {
      id: 'github-repo',
      label: 'GitHub 开源仓库 (Star)',
      url: 'https://github.com/shengxinjing/DeskCamo',
      isPlaceholder: false,
    },
    {
      id: 'github',
      label: 'GitHub 主页 (@shengxinjing)',
      url: 'https://github.com/shengxinjing',
      isPlaceholder: false,
    },
    {
      id: 'bilibili',
      label: 'B 站（哔哩哔哩）',
      url: 'https://space.bilibili.com/26995758',
      isPlaceholder: false,
    },
    {
      id: 'xiaohongshu',
      label: '小红书 · 花果山大圣',
      url: 'https://www.xiaohongshu.com/user/profile/5c7f6b130000000016008ed7',
      isPlaceholder: false,
    },
    {
      id: 'x',
      label: 'X (@shengxj1)',
      url: 'https://x.com/shengxj1',
      isPlaceholder: false,
    },
    {
      id: 'youtube',
      label: 'YouTube (@shengxj)',
      url: 'https://www.youtube.com/@shengxj',
      isPlaceholder: false,
    },
  ] satisfies BrandLinkItem[],
} as const;
