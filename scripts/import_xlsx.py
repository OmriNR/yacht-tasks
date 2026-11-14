#!/usr/bin/env python3
"""Convert the original "Masa To Do List.xlsx" into data/seed.json.

Uses only the Python standard library (an .xlsx file is a zip of XML files).

    python3 scripts/import_xlsx.py "/path/to/Masa To Do List.xlsx" data/seed.json

The server loads seed.json into the database the first time it starts
(or when run with `npm run reseed`).
"""
import html
import json
import re
import sys
import zipfile
from datetime import date, timedelta

EXCEL_EPOCH = date(1899, 12, 30)

# Original "מהות" values -> app task type
TYPE_MAP = {
    "תקלה חמורה": "תקלה חמורה",
    "תקלה": "תקלה",
    "בטיחות": "בטיחות",
    "בדיקה": "בדיקה",
    "טיפול": "טיפול",
    "שפצור": "שפצור",
    "לקנות": "לקנות",
    "אסטטיקה": "אסטטיקה",
    "נזרק": "אחר",
}

# Default priority per type: 1 = urgent ... 4 = low. Fixes come first.
TYPE_PRIORITY = {
    "תקלה חמורה": 1,
    "תקלה": 2,
    "בטיחות": 2,
    "תחזוקה": 3,
    "בדיקה": 3,
    "טיפול": 3,
    "החלפה": 3,
    "תשתית": 3,
    "שפצור": 3,
    "לקנות": 4,
    "אסטטיקה": 4,
    "אחר": 4,
}


def col_index(ref):
    letters = re.match(r"[A-Z]+", ref).group(0)
    n = 0
    for ch in letters:
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def read_sheets(path):
    z = zipfile.ZipFile(path)
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        xml = z.read("xl/sharedStrings.xml").decode("utf8")
        for si in re.findall(r"<si>(.*?)</si>", xml, re.S):
            shared.append(html.unescape("".join(re.findall(r"<t[^>]*>(.*?)</t>", si, re.S))))

    wb = z.read("xl/workbook.xml").decode("utf8")
    rels = z.read("xl/_rels/workbook.xml.rels").decode("utf8")
    rel_target = dict(re.findall(r'<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"', rels))
    rel_target.update({k: v for v, k in re.findall(r'<Relationship[^>]*Target="([^"]+)"[^>]*Id="([^"]+)"', rels)})

    sheets = {}
    for name, rid in re.findall(r'<sheet[^>]*name="([^"]+)"[^>]*r:id="([^"]+)"', wb):
        target = rel_target[rid].lstrip("/")
        if not target.startswith("xl/"):
            target = "xl/" + target
        xml = z.read(target).decode("utf8")
        rows = []
        for row in re.findall(r"<row[^>]*>(.*?)</row>", xml, re.S):
            cells = {}
            for ref, attrs, body in re.findall(r'<c r="([A-Z]+\d+)"([^>]*?)(?:/>|>(.*?)</c>)', row, re.S):
                v = re.search(r"<v>(.*?)</v>", body or "", re.S)
                if 't="inlineStr"' in attrs:
                    t = re.findall(r"<t[^>]*>(.*?)</t>", body or "", re.S)
                    val = html.unescape("".join(t))
                elif not v:
                    continue
                else:
                    val = html.unescape(v.group(1))
                    if 't="s"' in attrs:
                        val = shared[int(val)]
                cells[col_index(ref)] = val.strip()
            if cells:
                width = max(cells) + 1
                rows.append([cells.get(i, "") for i in range(width)])
        sheets[html.unescape(name)] = rows
    return sheets


def cell(row, i):
    return row[i].strip() if i < len(row) and row[i] is not None else ""


def parse_number(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return None


def parse_date(s):
    """Excel serial number or dd/mm/yyyy -> ISO date string, else None."""
    if not s:
        return None
    n = parse_number(s)
    if n is not None and 20000 < n < 80000:
        return (EXCEL_EPOCH + timedelta(days=int(n))).isoformat()
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", s)
    if m:
        d, mo, y = map(int, m.groups())
        try:
            if 2000 <= y <= 2100:
                return date(y, mo, d).isoformat()
        except ValueError:
            pass
    return None


def clean_num_str(s):
    n = parse_number(s)
    if n is not None and n == int(n):
        return str(int(n))
    return s


def add_months(iso, months):
    d = date.fromisoformat(iso)
    m = d.month - 1 + months
    y = d.year + m // 12
    m = m % 12 + 1
    import calendar
    day = min(d.day, calendar.monthrange(y, m)[1])
    return date(y, m, day).isoformat()


def import_todo(rows):
    tasks = []
    for row in rows[1:]:
        title = cell(row, 0)
        if not title:
            continue
        area = cell(row, 1) or "כללי"
        ttype = TYPE_MAP.get(cell(row, 2), "אחר")
        raw_status = cell(row, 3)
        raw_date = cell(row, 4)
        cost = parse_number(cell(row, 5))
        notes = []
        if cell(row, 6) and cell(row, 6) != "`":
            notes.append(cell(row, 6))

        status = "new"
        if raw_status == "OK":
            status = "done"
        elif raw_status.upper() == "ON GOING":
            status = "in_progress"
        elif raw_status == "לא רלוונטי":
            status = "done"
            notes.append("סומן כלא רלוונטי")
        elif parse_number(raw_status) is not None:
            # Open rows sometimes hold a price in the status column
            if cost is None:
                cost = parse_number(raw_status)

        completed_at = parse_date(raw_date)
        if raw_date and not completed_at:
            notes.append(f"תאריך מקורי: {raw_date}")

        tasks.append({
            "title": title,
            "area": area,
            "type": ttype,
            "priority": TYPE_PRIORITY.get(ttype, 3),
            "status": status,
            "cost": cost,
            "description": "\n".join(notes),
            "completed_at": completed_at if status == "done" else None,
        })
    return tasks


def import_maintenance(rows):
    tasks = []
    series = 0
    for row in rows[1:]:
        name = cell(row, 0)
        if not name:
            continue
        area = cell(row, 1)
        if not area or parse_number(area) is not None:
            area = "כללי"
        freq = cell(row, 2)
        action = cell(row, 3)
        last = parse_date(cell(row, 4))

        title = f"{name} – {action}" if action else name
        rec = {"rec_every": None, "rec_unit": None, "rec_hours": None, "rec_nm": None, "rec_event": None}
        notes = []
        m_hours = re.search(r"(\d+)\s*שעות", freq)
        m_years = re.search(r"(\d+)\s*שנ", freq)
        if m_hours:
            rec["rec_hours"] = float(m_hours.group(1))
        elif m_years:
            rec["rec_every"] = int(m_years.group(1))
            rec["rec_unit"] = "years"
        elif "הספנה" in freq:
            rec["rec_event"] = "haulout"
        elif "הפלגה" in freq:
            rec["rec_event"] = "presail"
        else:
            rec["rec_event"] = "asneeded"
            if freq:
                notes.append(f"תדירות מקורית: {freq}")

        series += 1
        sid = f"import-{series}"
        base = {
            "title": title,
            "area": area,
            "type": "תחזוקה",
            "priority": TYPE_PRIORITY["תחזוקה"],
            "series_id": sid,
            "description": "\n".join(notes),
            **rec,
        }
        if last:
            tasks.append({**base, "status": "done", "completed_at": last})
        nxt = {**base, "status": "new"}
        if last and rec["rec_unit"] == "years":
            nxt["due_date"] = add_months(last, 12 * rec["rec_every"])
        tasks.append(nxt)
    return tasks


def import_inventory(rows):
    items = []
    for row in rows[1:]:
        name = cell(row, 0)
        if not name:
            continue
        qty_raw = cell(row, 3)
        qty, unit = None, ""
        m = re.match(r"^\s*([\d.]+)\s*(.*)$", qty_raw)
        if m:
            qty = float(m.group(1))
            unit = m.group(2).strip()
        items.append({
            "name": name,
            "area": cell(row, 1) or "כללי",
            "part_no": clean_num_str(cell(row, 2)),
            "qty": qty if qty is not None else 0,
            "unit": unit,
            "price": parse_number(cell(row, 4)),
            "notes": cell(row, 5),
        })
    return items


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(1)
    sheets = read_sheets(sys.argv[1])
    names = list(sheets)
    todo = sheets.get("To Do List") or sheets[names[0]]
    maint = sheets.get("תחזוקה", [])
    inv = sheets.get("Inventory", [])

    tasks = import_todo(todo) + import_maintenance(maint)
    inventory = import_inventory(inv)
    with open(sys.argv[2], "w", encoding="utf8") as f:
        json.dump({"tasks": tasks, "inventory": inventory}, f, ensure_ascii=False, indent=1)
    done = sum(t["status"] == "done" for t in tasks)
    print(f"tasks: {len(tasks)} ({done} done), inventory: {len(inventory)} -> {sys.argv[2]}")


if __name__ == "__main__":
    main()
