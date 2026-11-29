export interface BrandLinkItem {
  id: string;
  label: string;
  url: string;
  /** Replace placeholder URLs with your real links before publishing. */
  isPlaceholder: boolean;
}

export const BRAND_CONFIG = {
  name: 'DeskCamo',
  zhName: '工位迷彩服',
  version: '0.1.0',
  taglineZh: '100% 免费开源 · 零接口纯本地',
  taglineEn: '100% Free & Open Source · Zero-API Local Only',
  followBarLabelZh: '免费开源 · 关注作者',
  followBarLabelEn: 'Free & OSS · Follow',
  skinLabels: {
    ide: 'Dark IDE',
    sheet: 'Cloud Sheet',
  },
  links: [
    {
      id: 'github',
      label: 'GitHub 仓库 (Star)',
      url: 'https://github.com/your-handle/deskcamo',
      isPlaceholder: true,
    },
    {
      id: 'social',
      label: '作者主页 (x.com / B 站 / 小红书)',
      url: 'https://github.com/your-handle',
      isPlaceholder: true,
    },
    {
      id: 'column',
      label: '从零手搓 AI Agent 专栏',
      url: 'https://github.com/your-handle/build-your-agent',
      isPlaceholder: true,
    },
  ] satisfies BrandLinkItem[],
} as const;
