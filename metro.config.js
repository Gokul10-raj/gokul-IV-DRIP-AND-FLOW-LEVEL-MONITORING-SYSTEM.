const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Treat TensorFlow Lite models as binary assets. Do not add `tflite` to
// sourceExts, otherwise Metro may try to parse the binary model as JS source.
config.resolver.assetExts.push('tflite');

module.exports = config;
