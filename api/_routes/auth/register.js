'use strict';

module.exports = require('../../../server/auth-handler').createAuthHandler('register');
module.exports.config = { api: { bodyParser: { sizeLimit: '16kb' } } };
