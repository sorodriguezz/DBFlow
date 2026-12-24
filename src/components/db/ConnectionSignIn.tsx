/**
 * The pieces of the connection form that are only one driver's: its own fields, and how Oracle is
 * addressed.
 */
import type { ReactNode } from "react";
import { Checkbox } from "../common/Checkbox";
import { Select } from "../common/Select";
import { INPUT, Row } from "./dbChrome";
import { FileRow } from "./FileRow";
import { useT } from "../../state/languageStore";
import { withUrlValue, type DriverField } from "../../lib/db/drivers";
import type { DbConnectionConfig } from "../../types/database";
import { FIELD_LABEL } from "../../lib/db/logins";

/** A driver's own fields, two to a row; a file takes the whole of one, with its picker. */
export function SignInFields({ fields, files = [], config, patch, children }: { fields: DriverField[]; files?: string[]; config: DbConnectionConfig; patch: (partial: Partial<DbConnectionConfig>) => void; children?: ReactNode }) {
  const t = useT();
  if (!fields.length && !children) return null;
  const value = (name: string) => config.url_values.find(([key]) => key === name)?.[1] ?? "";
  const set = (name: string, text: string) => patch({ url_values: withUrlValue(config.url_values, name, text) });
  const label = (field: DriverField) => (FIELD_LABEL[field.name] ? t(FIELD_LABEL[field.name]) : field.label);
  const isSwitch = (field: DriverField) => field.fallback === "true" || field.fallback === "false";
  const boxes = fields.filter((field) => !files.includes(field.name) && !isSwitch(field));
  const count = boxes.length + (children ? 1 : 0);
  return (
    <div className="space-y-2.5">
      {count > 0 && (
        <div className={count > 1 ? "grid grid-cols-2 gap-2" : ""}>
          {children}
          {boxes.map((field) => (
            <Row key={field.name} label={label(field)}>
              <input value={value(field.name)} onChange={(e) => set(field.name, e.target.value)} placeholder={field.fallback ?? ""} spellCheck={false} autoComplete="off" className={INPUT} />
            </Row>
          ))}
        </div>
      )}
      {fields
        .filter((field) => files.includes(field.name))
        .map((field) => (
          <FileRow key={field.name} label={label(field)} value={value(field.name)} onChange={(path) => set(field.name, path)} />
        ))}
      {fields.filter(isSwitch).map((field) => (
        <label key={field.name} className="flex cursor-pointer items-center gap-2 text-note text-[var(--cf-text)]">
          <Checkbox checked={(value(field.name) || field.fallback) === "true"} onChange={(checked) => set(field.name, String(checked) === field.fallback ? "" : String(checked))} />
          {label(field)}
        </label>
      ))}
    </div>
  );
}

export function option(config: DbConnectionConfig, name: string): string {
  return config.options.find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] ?? "";
}

/** The options with one set, or taken out when emptied. */
export function withOption(options: [string, string][], name: string, value: string): [string, string][] {
  const rest = options.filter(([key]) => key.toLowerCase() !== name.toLowerCase());
  return value === "" ? rest : [...rest, [name, value]];
}

const TNS_FOLDER = "oracle.net.tns_admin";

export const isTns = (config: DbConnectionConfig) => option(config, "tns") === "true";

/** Service name, SID, or a name out of `tnsnames.ora` — which replaces the host and the port. */
export function OracleAddress({ config, patch }: { config: DbConnectionConfig; patch: (partial: Partial<DbConnectionConfig>) => void }) {
  const t = useT();
  const tns = isTns(config);
  const set = (by: string) => patch({ options: withOption(withOption(config.options, "sid", by === "sid" ? "true" : ""), "tns", by === "tns" ? "true" : "") });
  return (
    <div className="mt-2 space-y-2.5">
      <Row label={t("db.urlTemplate")}>
        <Select
          value={tns ? "tns" : option(config, "sid") === "true" ? "sid" : "service"}
          onChange={set}
          options={[
            { value: "service", label: t("db.oracle.service") },
            { value: "sid", label: t("db.oracle.sid") },
            { value: "tns", label: t("db.oracle.tns") },
          ]}
          size="field"
        />
      </Row>
      {tns && (
        <>
          <Row label={t("db.oracle.tnsName")}>
            <input data-cf-field="database" value={config.database} onChange={(e) => patch({ database: e.target.value })} spellCheck={false} autoComplete="off" className={INPUT} />
          </Row>
          <FileRow label={t("db.oracle.tnsFolder")} hint={t("db.oracle.tnsFolderHint")} directory value={option(config, TNS_FOLDER)} onChange={(folder) => patch({ options: withOption(config.options, TNS_FOLDER, folder) })} />
        </>
      )}
    </div>
  );
}

/** What SYS has to say it comes as. */
export function OracleRole({ config, patch }: { config: DbConnectionConfig; patch: (partial: Partial<DbConnectionConfig>) => void }) {
  const t = useT();
  return (
    <Row label={t("db.oracle.role")}>
      <Select
        value={option(config, "internal_logon").toLowerCase()}
        onChange={(role) => patch({ options: withOption(config.options, "internal_logon", role) })}
        options={[
          { value: "", label: t("db.oracle.roleNormal") },
          { value: "sysdba", label: "SYSDBA" },
          { value: "sysoper", label: "SYSOPER" },
        ]}
        size="field"
      />
    </Row>
  );
}
