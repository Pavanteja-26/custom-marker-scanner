module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    [
      'react-native-reanimated/plugin',
      {
        // Enable worklet support for frame processors
        globals: ['__detectMarker'],
      },
    ],
  ],
};
