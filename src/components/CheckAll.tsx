"use client";

/** Ô chọn tất cả: bật hoặc tắt mọi ô có cùng name trong cùng form. */
export function CheckAll({ name, label = "Chọn tất cả" }: { name: string; label?: string }) {
  return (
    <label className="check small" style={{ margin: 0 }}>
      <input
        type="checkbox"
        style={{ width: "auto" }}
        onChange={(e) => {
          const form = e.currentTarget.form;
          form?.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"]`).forEach((x) => (x.checked = e.currentTarget.checked));
        }}
      />{" "}
      {label}
    </label>
  );
}
