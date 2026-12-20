// An error meant for the user: its message is shown as it is.
export const fail = (message, statusCode = 400, code) => Object.assign(new Error(message), { statusCode, code });
