import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.retroflag.game',
  appName: 'RETRO FLAG',
  webDir: 'dist',
  ios: { contentInset: 'never', backgroundColor: '#1b3a1a' },
};

export default config;
