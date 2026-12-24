/** What each way of signing in is called, and what the boxes are called under it. */
import type { TranslationKey } from "../i18n/translations";

type Keys = Record<string, TranslationKey>;

export const LOGIN_LABEL: Keys = {
  password: "db.authPassword",
  userOnly: "db.login.userOnly",
  none: "db.login.none",
  noSasl: "db.login.noSasl",
  windows: "db.login.windows",
  ldap: "db.login.ldap",
  pgpass: "db.login.pgpass",
  x509: "db.login.x509",
  keyPair: "db.login.keyPair",
  keyFile: "db.login.keyFile",
  keys: "db.login.keys",
  profile: "db.login.profile",
  environment: "db.login.environment",
  token: "db.login.token",
  oauth: "db.login.oauth",
  apiKey: "db.login.apiKey",
  application: "db.login.application",
  browser: "db.login.browser",
};

export const LOGIN_HINT: Keys = {
  windows: "db.login.windowsHint",
  ldap: "db.login.ldapHint",
  pgpass: "db.login.pgpassHint",
  environment: "db.login.environmentHint",
  browser: "db.login.browserHint",
};

export const LOGIN_USER: Keys = { application: "db.clientId" };

export const LOGIN_PASSWORD: Keys = {
  token: "db.login.tokenBox",
  oauth: "db.login.tokenBox",
  keyPair: "db.login.passphraseBox",
  apiKey: "db.login.apiKey",
  application: "db.clientSecret",
};

/** The fields named in plain words; any other goes by the name its vendor gives it. */
export const FIELD_LABEL: Keys = {
  key: "db.login.field.key",
  keyFile: "db.login.field.privateKey",
  credentials: "db.login.field.key",
  domain: "db.login.field.domain",
  profile: "db.login.field.profile",
  fingerprint: "db.login.field.fingerprint",
  create: "db.login.field.create",
};
