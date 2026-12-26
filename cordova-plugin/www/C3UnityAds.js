const exec = require('cordova/exec');

const SERVICE = 'C3UnityAds';

module.exports = {
    // Every ad state change arrives here as { event, placementId, ... }.
    setEventListener (listener) {
        exec(listener, null, SERVICE, 'setEventListener', []);
    },

    // Resolves once the native side has finished: a load has loaded or failed, or a
    // full-screen ad has closed. Rejects only if the command itself could not run.
    call (action, options) {
        return new Promise((resolve, reject) => {
            exec(resolve, reject, SERVICE, action, [options || {}]);
        });
    }
};
