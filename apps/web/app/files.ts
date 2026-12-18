import Papa from "papaparse";
import { unzipSync } from "fflate";
import { testCase, publicOnly, type Dict } from "../../../packages/contracts";
export async function dataset(file: File) {
  if (file.size > 800000) throw Error("File quá lớn");
  let rows: Dict[] = [];
  if (/\.xlsx$/i.test(file.name)) {
    let total = 0,
      count = 0;
    const buf = await file.arrayBuffer();
    unzipSync(new Uint8Array(buf), {
      filter: (f) => {
        total += f.originalSize;
        if (
          ++count > 100 ||
          total > 4000000 ||
          f.originalSize > Math.max(f.size * 100, 50000)
        )
          throw Error("File nén bất thường");
        return false;
      },
    });
    const { readSheet } = await import("read-excel-file/browser");
    const [keys, ...data] = await readSheet(file);
    rows = data.map((r) =>
      Object.fromEntries(keys.map((k, i) => [String(k), r[i]])),
    );
  } else if (/\.csv$/i.test(file.name)) {
    const parsed = Papa.parse<Dict>(await file.text(), {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: true,
    });
    if (parsed.errors.length) throw Error("CSV không hợp lệ");
    rows = parsed.data;
  } else if (/\.json$/i.test(file.name)) rows = JSON.parse(await file.text());
  else throw Error("Chọn CSV, XLSX hoặc JSON");
  if (!Array.isArray(rows) || !rows.length || rows.length > 500)
    throw Error("Cần 1–500 hàng");
  return publicOnly(
    rows.map((r, i) =>
      testCase.parse({
        label: "TC" + (i + 1),
        ...(r.input ? r : { input: r }),
      }),
    ),
  );
}
