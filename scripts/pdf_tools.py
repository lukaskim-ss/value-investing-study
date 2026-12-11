"""PDF 빌드 보조 도구 (pypdf 필요).

사용법:
  python3 pdf_tools.py dests BODY.pdf
      이름 있는 이동 위치별 쪽 번호(1부터)를 JSON으로 출력한다.
  python3 pdf_tools.py assemble COVER.pdf BODY.pdf OUT.pdf
      표지를 맨 앞에 넣고, 쪽 표시(표지, 1, 2, ...)와 메타데이터를 설정한다.
"""
import json
import sys

from pypdf import PdfReader, PdfWriter
from pypdf.generic import NameObject


def dests(body_path):
    reader = PdfReader(body_path)
    result = {}
    for name, dest in reader.named_destinations.items():
        result[str(name).lstrip("/")] = reader.get_destination_page_number(dest) + 1
    print(json.dumps(result, ensure_ascii=False))


def assemble(cover_path, body_path, out_path):
    cover = PdfReader(cover_path)
    writer = PdfWriter(clone_from=body_path)
    writer.insert_page(cover.pages[0], 0)
    total = len(writer.pages)
    writer.set_page_label(0, 0, prefix="표지")
    writer.set_page_label(1, total - 1, style="/D", start=1)
    writer.add_metadata({
        "/Title": "가치투자 기초 입문서",
        "/Subject": "재무제표부터 가치평가, 투자 원칙까지 24주 과정",
        "/Keywords": "가치투자, 재무제표, 밸류에이션, DCF, RIM",
    })
    writer._root_object[NameObject("/PageMode")] = NameObject("/UseOutlines")
    with open(out_path, "wb") as f:
        writer.write(f)


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "dests":
        dests(sys.argv[2])
    elif cmd == "assemble":
        assemble(*sys.argv[2:5])
    else:
        sys.exit(f"알 수 없는 명령: {cmd}")
