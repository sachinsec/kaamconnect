"use client";

import type { IndianLocationDraft } from "@/types/location";

type Props = {
  value: IndianLocationDraft;
  onChange: (value: IndianLocationDraft) => void;
};

export function LocationSelector({ value, onChange }: Props) {
  const field = (key: keyof IndianLocationDraft, label: string, required = true) => (
    <label className="location-field" key={key} htmlFor={`location-${key}`}>
      {label}{required ? "" : " (optional)"}
      <input
        id={`location-${key}`}
        value={value[key]}
        maxLength={key === "pincode" ? 6 : 100}
        inputMode={key === "pincode" ? "numeric" : undefined}
        autoComplete={key === "city" ? "address-level2" : key === "state" ? "address-level1" : "off"}
        onChange={(event) => onChange({ ...value, [key]: event.currentTarget.value })}
      />
    </label>
  );

  return <fieldset className="location-selector">
    <legend>Service location</legend>
    {field("city", "City / village")}
    {field("district", "District")}
    {field("state", "State / Union Territory")}
    {field("pincode", "PIN code", false)}
    <small className="location-data-note">Enter the location names you use locally. Official directory lookup is not required.</small>
  </fieldset>;
}

export function locationSelectionFromSaved(value: unknown): IndianLocationDraft {
  if (!value || typeof value !== "object") return { city: "", district: "", state: "", pincode: "" };
  const record = value as Record<string, unknown>;
  const legacy = record.administrative && typeof record.administrative === "object"
    ? record.administrative as Record<string, unknown>
    : undefined;
  const oldName = (key: string) => {
    const item = legacy?.[key];
    return item && typeof item === "object" && "nameEn" in item && typeof item.nameEn === "string" ? item.nameEn : "";
  };
  return {
    city: typeof record.city === "string" ? record.city : oldName("village"),
    district: typeof record.district === "string" ? record.district : oldName("district"),
    state: typeof record.state === "string" ? record.state : oldName("state"),
    pincode: typeof record.pincode === "string" ? record.pincode : "",
  };
}
