// Chuyển schema zod sang JSON Schema cho từng hãng, và kiểm lại dữ liệu AI trả về.
import { z } from "zod";

type Node = Record<string, any>;

export function jsonSchemaOf(schema: z.ZodType): Node {
  const j = z.toJSONSchema(schema) as Node;
  delete j.$schema;
  return j;
}

// OpenAI (chế độ strict) không nhận các từ khóa này.
const DROP = ["$schema", "default", "minLength", "maxLength", "examples", "title", "propertyNames"];

/**
 * Chỉnh JSON Schema theo yêu cầu "strict" của OpenAI: mọi thuộc tính đều bắt buộc, không có thuộc tính lạ.
 * Thuộc tính vốn không bắt buộc được đổi thành cho phép null; parseLoose bỏ các null đó trước khi kiểm bằng zod.
 */
export function strictify(node: any): any {
  if (Array.isArray(node)) return node.map(strictify);
  if (!node || typeof node !== "object") return node;
  const out: Node = {};
  for (const [k, v] of Object.entries(node)) {
    if (DROP.includes(k)) continue;
    if (k === "properties" && v && typeof v === "object") {
      const required: string[] = Array.isArray(node.required) ? node.required : [];
      out.properties = Object.fromEntries(
        Object.entries(v as Node).map(([name, child]) => {
          const s = strictify(child);
          return [name, required.includes(name) ? s : { anyOf: [s, { type: "null" }] }];
        }),
      );
    } else if (k === "oneOf") out.anyOf = strictify(v);
    else if (k !== "required" && k !== "additionalProperties") out[k] = strictify(v);
  }
  if (out.properties) {
    out.required = Object.keys(out.properties);
    out.additionalProperties = false;
  }
  return out;
}

function dropNulls(v: any): any {
  if (Array.isArray(v)) return v.map(dropNulls);
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null).map(([k, x]) => [k, dropNulls(x)]));
}

/** Kiểm dữ liệu theo schema zod. Thử lại sau khi bỏ các giá trị null do chế độ strict thêm vào. */
export function parseLoose<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const first = schema.safeParse(data);
  if (first.success) return first.data;
  const second = schema.safeParse(dropNulls(data));
  if (second.success) return second.data;
  throw new Error("AI trả về dữ liệu không đúng định dạng.");
}

/** Lấy JSON từ câu trả lời dạng chữ (có thể bị bọc trong ```json). */
export function parseJsonText(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(t);
  } catch {
    throw new Error("AI trả về dữ liệu không đúng định dạng.");
  }
}
