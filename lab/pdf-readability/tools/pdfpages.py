"""pdfpages.py — helpers for the app's jsPDF output (EXPERIMENT tooling).

jsPDF writes ONE resource dictionary shared by every page, listing all page
images; each page's content stream draws exactly one of them (`/In Do`). These
helpers resolve the image a page actually draws, and copy single pages with only
that image, byte-for-byte (same image object dictionary, same JPEG stream, same
content stream and A4 geometry).
"""
import re
import pymupdf

def drawn_image_xref(doc, pno):
    page = doc[pno]
    content = b"".join(doc.xref_stream(x) for x in page.get_contents())
    names = re.findall(rb"/([A-Za-z0-9_.]+)\s+Do", content)
    assert len(names) == 1, f"page {pno + 1}: expected one image draw, found {names}"
    name = names[0].decode()
    kind, val = doc.xref_get_key(page.xref, f"Resources/XObject/{name}")
    if kind != "xref":  # resources may be inherited from the page tree
        res_kind, res_val = doc.xref_get_key(page.xref, "Resources")
        m = re.search(rf"/{re.escape(name)}\s+(\d+)\s+0\s+R", res_val)
        assert m, f"page {pno + 1}: image {name} not found in resources"
        return int(m.group(1)), name
    return int(val.split()[0]), name

def copy_page_only_its_image(src, pno, dst):
    """Append src page pno to dst with a Resources dict naming only the image the
    page draws; save dst with garbage collection to drop the other images.
    Returns the raw JPEG bytes so callers can assert the copy is byte-identical."""
    xref, name = drawn_image_xref(src, pno)
    dst.insert_pdf(src, from_page=pno, to_page=pno)
    newp = dst[-1]
    kind, val = dst.xref_get_key(newp.xref, "Resources")
    res = dst.xref_object(int(val.split()[0])) if kind == "xref" else val
    import re as _re
    m = _re.search(rf"/{_re.escape(name)}\s+(\d+)\s+0\s+R", res)
    assert m, f"copied page {pno + 1}: image {name} not found"
    nx = int(m.group(1))
    dst.xref_set_key(newp.xref, "Resources", f"<</ProcSet [/PDF /Text /ImageB /ImageC /ImageI] /XObject <</{name} {nx} 0 R>>>>")
    assert dst.xref_stream_raw(nx) == src.xref_stream_raw(xref), "image stream changed in copy"
    return src.xref_stream_raw(xref)
