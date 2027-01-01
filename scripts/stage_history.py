"""Read an organizer-supplied workbook into a local update for the approved roster.
Never contacts a service, executes formulas or changes the source.
"""
import argparse
import csv
import io
import json
from pathlib import Path
import re
import tempfile
from collections import defaultdict

from unicodedata import normalize

PRIVATE = Path(__file__).resolve().parents[1] / 'private'


def clean(text):
    if text is None:
        return ''
    if not isinstance(text, str) or text.lstrip().startswith(('=', '+', '-', '@')) or '\n' in text:
        raise ValueError('Check the worksheet for a formula or non-text value.')
    return ' '.join(text.split())


def label_key(value):
    # Use the same name normalization as the in-app CSV matcher.
    return ' '.join(normalize('NFKC', value).lower().split())


def recipient_label(value):
    words = ' '.join(re.sub(r'[?()]', ' ', label_key(value)).split())
    note = r'(?:i think|maybe|probably|possibly|unsure|not sure|best guess|i guess)'
    return re.sub(rf'^{note}(?:[\s,:-]+|$)|[\s,:-]+{note}$', '', words).strip()


def prepare(people, mapping, cells):
    columns = [clean(s).lower() for s in next(cells)]
    years = [(i, key) for i,key in enumerate(columns) if re.fullmatch(r'\d{4} name', key)]
    if (columns[:2] != ['name','email'] or not years or
        len(set(filter(None,columns))) != len(list(filter(None,columns))) or
        any(not 1900 <= int(k[:4]) < 2027 for _,k in years)):
        raise ValueError('Check the Name, Email and year headers before importing.')
    labels = defaultdict(set)
    result = {}
    for person in people:
        name = person['Name']
        first,_,rest = clean(name).partition(' ')
        labels[label_key(name)].add(name)
        labels[label_key(first)].add(name)
        if rest:
            labels[label_key(first+' '+rest[0])].add(name)
        preferred = person['Preferred name']
        if preferred:
            labels[label_key(preferred)].add(name)
            if rest:
                labels[label_key(preferred+' '+rest[0])].add(name)
            labels[label_key(preferred+' '+rest)].add(name)
        result[name] = {**person, **{year:'' for _,year in years}}
    for alias,name in mapping['aliases'].items():
        if name not in result:
            raise ValueError('An alias no longer matches the approved roster.')
        labels[label_key(alias)].add(name)
    def resolve(label):
        found=labels[label_key(label)]
        return next(iter(found)) if len(found)==1 else None
    seen,addresses=set(),set()
    skipped,unresolved=[],[]
    for index,row in enumerate(cells,2):
        if not any(row):
            continue
        name=resolve(clean(row[0]))
        if not name:
            skipped.append(index)
            continue
        if name in seen:
            raise ValueError(f'Duplicate person on row {index}.')
        seen.add(name)
        email=clean(row[1]).lower()
        if email:
            if email in addresses or not re.fullmatch(r'[^@\s]+@[^@\s]+\.[^@\s]+',email):
                raise ValueError(f'Check the email on row {index}.')
            addresses.add(email)
            result[name]['Email']=email
        for col,year in years:
            label=recipient_label(clean(row[col] if col<len(row) else ''))
            if not label:
                continue
            recipient=resolve(label)
            if not recipient or name==recipient:
                unresolved.append([index,year])
                continue
            result[name][year]=recipient
    stream=io.StringIO()
    output=csv.DictWriter(stream,fieldnames=list(next(iter(result.values()))))
    output.writeheader()
    output.writerows(result.values())
    return {'text':stream.getvalue(),'skippedRows':skipped,'unresolved':unresolved,
            'profiles':len(result),'emails':len(addresses),
            'picks':sum(bool(row[k]) for row in result.values() for _,k in years)}


def main():
    import openpyxl
    cli=argparse.ArgumentParser()
    cli.add_argument('workbook',type=Path)
    args=cli.parse_args()
    mapping=json.loads((PRIVATE/'history-match.json').read_text())
    with (PRIVATE/'roster-template.csv').open(encoding='utf-8-sig') as f:
        people=list(csv.DictReader(f))
    book=openpyxl.load_workbook(args.workbook,read_only=True,data_only=False,keep_links=False)
    try:
        update=prepare(people,mapping,book['Sheet1'].iter_rows(values_only=True))
    finally:
        book.close()
    with tempfile.NamedTemporaryFile('w',dir=PRIVATE,prefix='history-',suffix='.json',delete=False) as out:
        json.dump(update,out)
    print('Local staged update',Path(out.name).name,{k:v for k,v in update.items() if k!='text'})


if __name__=='__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, StopIteration, IndexError) as error:
        raise SystemExit(f'Workbook preparation stopped ({type(error).__name__}). Check roster, rows and headers.')
