"""
Tiện ích tùy chọn: Tách 13 tệp bài học HTML5 gốc (Bài 16 - Bài 28) từ tệp Word tổng hợp
Tong_Hop_Ma_Nguon_Nha_May_Du_Lieu_Bai_16_den_28.docx ra thư mục public/assets/lessons/.

Cách chạy:
  pip install python-docx
  python tools/import_docx_lessons.py Tong_Hop_Ma_Nguon_Nha_May_Du_Lieu_Bai_16_den_28.docx
"""
import os
import re
import sys

def main() -> None:
    if len(sys.argv) < 2:
        print("Cách dùng: python tools/import_docx_lessons.py <duong_dan_file_docx>")
        sys.exit(1)

    try:
        from docx import Document
    except ImportError:
        print("Vui lòng cài đặt: pip install python-docx")
        sys.exit(1)

    docx_path = sys.argv[1]
    out_dir = os.path.join("public", "assets", "lessons")
    os.makedirs(out_dir, exist_ok=True)

    doc = Document(docx_path)
    full_text = "\n".join(p.text for p in doc.paragraphs)
    blocks = re.findall(r"<!DOCTYPE html>[\s\S]*?</html>", full_text, flags=re.IGNORECASE)

    print(f"Tìm thấy {len(blocks)} tệp HTML5 trong {docx_path}.")
    for idx, html in enumerate(blocks, start=16):
        dest = os.path.join(out_dir, f"bai{idx}.html")
        with open(dest, "w", encoding="utf-8") as f:
            f.write(html)
        print(f"  -> Đã xuất {dest} ({len(html):,} ký tự)")

if __name__ == "__main__":
    main()
