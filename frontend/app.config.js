// Adds the Firebase file for Android phone alerts when it is present (see docs/ANDROID.md, step 3).
// Everything else is in app.json.
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const firebase = path.join(__dirname, 'google-services.json');
  return {
    ...config,
    android: { ...config.android, ...(fs.existsSync(firebase) ? { googleServicesFile: './google-services.json' } : {}) },
  };
};
