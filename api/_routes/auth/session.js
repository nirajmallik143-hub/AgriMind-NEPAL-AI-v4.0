'use strict';

module.exports = require('../../../server/auth-handler').createAuthHandler('session');
module.exports.config = { api: { bodyParser: { sizeLimit: '16kb' } } };
