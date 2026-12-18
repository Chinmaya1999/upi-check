const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const root = path.resolve(__dirname, '..');
const config = getDefaultConfig(__dirname);

// Share the pure-TS transaction engine with the backend.
config.watchFolders = [path.join(root, 'packages/core')];
config.resolver.extraNodeModules = { '@upi/core': path.join(root, 'packages/core/src') };
// expo-sqlite on web loads a wasm binary.
config.resolver.assetExts.push('wasm');
// Web preview only: expo-secure-store has no web implementation, so use localStorage there.
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (ctx, name, platform) => {
  if (platform === 'web' && name === 'expo-secure-store') return { type: 'sourceFile', filePath: path.join(__dirname, 'src/web/secure-store.ts') };
  return (upstream ?? ctx.resolveRequest)(ctx, name, platform);
};
module.exports = config;
