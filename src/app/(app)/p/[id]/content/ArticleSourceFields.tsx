/** Ô nhập nguồn bài: dán HTML, URL công khai, hoặc link Google Docs. */
export function ArticleSourceFields({ defaults }: { defaults?: { keyword?: string; title?: string | null; meta?: string | null; writer?: string | null; type?: string; url?: string | null; html?: string | null } }) {
  const d = defaults ?? {};
  return (
    <>
      <div className="grid grid-2">
        <div className="field"><label>Từ khóa chính</label><input name="keyword" required defaultValue={d.keyword ?? ""} /></div>
        <div className="field"><label>Người viết</label><input name="writer" defaultValue={d.writer ?? ""} placeholder="Tên người viết" /></div>
      </div>
      <div className="field">
        <label>Title (SEO)</label>
        <input name="title" defaultValue={d.title ?? ""} placeholder="Để trống thì lấy thẻ title trong bài" />
      </div>
      <div className="field">
        <label>Meta description</label>
        <textarea name="meta_description" defaultValue={d.meta ?? ""} style={{ minHeight: 50 }} placeholder="Để trống thì lấy meta trong bài" />
      </div>
      <div className="field">
        <label>Nguồn bài</label>
        <select name="source_type" defaultValue={d.type ?? "gdoc"}>
          <option value="gdoc">Link Google Docs</option>
          <option value="url">URL công khai (bài đã đăng hoặc bản xem trước)</option>
          <option value="paste">Dán HTML</option>
        </select>
        <div className="help">Google Docs cần bật chia sẻ &quot;Bất kỳ ai có đường liên kết đều có thể xem&quot;. Mỗi lần bấm Chấm lại, tool tải bản mới nhất.</div>
      </div>
      <div className="field">
        <label>Link Google Docs hoặc URL</label>
        <input name="source_url" defaultValue={d.url ?? ""} placeholder="https://docs.google.com/document/d/.../edit" />
      </div>
      <div className="field">
        <label>HTML bài viết (khi chọn Dán HTML)</label>
        <textarea name="html" defaultValue={d.type === "paste" ? d.html ?? "" : ""} style={{ minHeight: 120, fontFamily: "var(--mono)", fontSize: 12 }} placeholder="<h1>...</h1><p>...</p>" />
      </div>
    </>
  );
}
