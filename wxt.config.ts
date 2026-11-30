import { defineConfig } from 'wxt';
import { ALL_SITE_ORIGINS } from './src/config/sites';

export default defineConfig({
  outDir: 'release',
  modules: ['@wxt-dev/module-react'],
  manifestVersion: 3,
  manifest: {
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    icons: {
      16: 'icon/16.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    permissions: ['storage', 'activeTab', 'scripting'],
    optional_host_permissions: [...ALL_SITE_ORIGINS],
    web_accessible_resources: [
      {
        resources: ['images/author-douyin-qr.png', 'icon/48.png'],
        matches: [...ALL_SITE_ORIGINS],
      },
    ],
  },
  hooks: {
    'build:manifestGenerated': (_wxt, manifest) => {
      delete manifest.host_permissions;
    },
  },
});
