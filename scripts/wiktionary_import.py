"""Rebuild the pinned Latin edition. Only the edition refresh needs Lua.

Run from a scratch directory containing the three checksummed Kaikki files.
See sources/wiktionary/NOTICE.md. Ordinary reader builds use the frozen edition.
"""
import argparse
import collections
import csv
import gzip
import hashlib
import json
import multiprocessing
from pathlib import Path
import tarfile
import unicodedata

import wiktionary_tables as tables

SOURCE = Path(__file__).resolve().parents[1] / "sources/wiktionary"
INPUTS = {
    "latin.jsonl.gz": "621efbea7ffcec747aa39d03fbf54eb316de47a9af9cf7fa5a0a95a9fbf19b1a",
    "modules.tar.gz": "72d43439fa6f74071a9e9a22bae87635e2ebded79a3d163bd0f359e747537a52",
    "templates.tar.gz": "22ee7e997c598a3e4238ef682b51ed03726c53a00fb0a8f8bb174d62fa86e36e",
}
CASES = {"nominative", "vocative", "genitive", "dative", "accusative", "ablative", "locative"}
PERSONS = {"first-person", "second-person", "third-person"}


def form(sense):
    return 'form-of' in sense.get('tags', ()) or bool(sense.get('form_of'))


def head_types(d):
    return {t['args'].get('2', '') if t['name'] == 'head' else t['name']
            for t in d.get('head_templates', [])}


def form_header(d):
    return any(h.endswith(' form') or h in {'nf', 'vf', 'adjf', 'partf', 'noun forms'}
               for h in head_types(d))


def lexical(d, sense, decisions):
    # A relation is not a verdict on the whole spelling, part of speech
    # or even sense. English Wiktionary uses form-of for derivation too.
    if sense['id'] in decisions:
        return decisions[sense['id']] == 'keep'
    tags = set(sense.get('tags', []))
    if form_header(d):
        return 'abbreviation' in tags
    if not form(sense):
        return True
    if 'diminutive' in tags:
        return True
    if tags & (CASES | PERSONS):
        return False
    # Equality against the actual linked word only. A translated sense
    # like "comparative degree of bonus; better" does not equal this label.
    for target in sense['form_of']:
        word = target["word"]
        if tags & {"comparative", "superlative"} and any(
                sense.get("glosses") == [degree + " degree of " + word]
                for degree in tags & {"comparative", "superlative"}):
            return False
        if 'participle' in tags and any(
                sense.get("glosses") == [prefix + "participle of " + word]
                for prefix in ("", "present ", "present active ", "perfect ", "perfect passive ",
                               "future active ", "future passive ", "past ", "past passive ")):
            return False
    return True


def invocation(d, t):
    return d.get('original_title', d['word']), json.dumps(t, ensure_ascii=False, sort_keys=True)


def candidates():
    with gzip.open("latin.jsonl.gz") as src:
        for line in src:
            d = json.loads(line)
            if d['lang_code'] != "la":
                raise ValueError("Unexpected language")
            if (form_header(d) and all(form(s) for s in d['senses'])
                    and not d.get('inflection_templates') and not any(f.get('source') for f in d.get('forms', []))):
                continue
            yield d


def prepare(db):
    from wikitextprocessor import Wtp
    from wikitextprocessor.interwiki import init_interwiki_map
    wtp = Wtp(db_path=db, quiet=True)
    init_interwiki_map(wtp)
    for name, ns, model in [('modules', 828, 'Scribunto'), ('templates', 10, 'wikitext')]:
        with tarfile.open(name + '.tar.gz', 'r|gz') as arc:
            for item in arc:
                if item.isfile() and item.name.endswith('.txt'):
                    title = item.name[:-4].replace('/', ':', 1)
                    wtp.add_page(title, ns, arc.extractfile(item).read().decode('utf8'), model=model)
        wtp.db_conn.commit()
    wtp.close_db_conn()


def start(db):
    from wikitextprocessor import Wtp
    global processor
    processor = Wtp(db_path=db, quiet=True, quiet_output=True)


def expand(item):
    title, data = item
    spec = json.loads(data)
    template = '{{' + spec['name'] + ''.join('|' + k + '=' + v for k, v in spec['args'].items()) + '}}'
    processor.start_page(title)
    markup = processor.expand(template)
    if processor.errors or '{|' not in markup or 'class="error"' in markup:
        raise ValueError((title, spec, processor.errors))
    return title, data, tables.render(markup)


def generate(workers):
    db = Path("pages.db")
    if db.exists():
        raise FileExistsError("Use a fresh scratch directory")
    prepare(db)
    calls = {}
    with open('pool.jsonl', 'w', encoding='utf-8') as out:
        for d in candidates():
            for t in d.get("inflection_templates", []):
                calls[invocation(d, t)] = None
            print(json.dumps(d, ensure_ascii=False), file=out)
    with multiprocessing.Pool(workers, start, (db,)) as pool, open("rendered.jsonl", "w", encoding="utf-8") as out:
        for i, row in enumerate(pool.imap(expand, calls, chunksize=24), 1):
            print(json.dumps(row, ensure_ascii=False), file=out)
            if i % 5000 == 0:
                print(i, 'template expansions', flush=True)


def display_head(d):
    # Restore printed quantity only when a source canonical form explicitly
    # spells the page title. Do not invent aliases from other forms or links.
    for f in d.get("forms", []):
        if 'canonical' in f.get('tags', ()):
            bare = ''.join(ch for ch in unicodedata.normalize("NFD", f['form']) if not unicodedata.combining(ch))
            if bare == d["word"]:
                return f['form']
    return d["word"]


# The named template produced the actual table. Wiktextract's surrounding
# heading occasionally says "conjugation" for a noun or vice versa.
TABLE_SECTIONS = {
    **dict.fromkeys(("sa-decl-noun-m", "sa-decl-noun-f", "sa-decl-noun-n", "sa-decl-adj-mfn",
                     "sa-decl-adj", "sa-decl-num", "grc-decl", "grc-adecl", "grc-ndecl", "grc-decl-art",
                     "grc-decl-blank-sing", "grc-decl-blank-M-sing", "grc-decl-blank-full",
                     "grc-adecl-blank-mn-novoc", "grc-decl-blank-M-plur", "grc-decl-blank-plur",
                     "grc-decl-blank-F-sing", "grc-adecl-blank-novoc"), "Declension"),
    **dict.fromkeys(("sa-conj", "sa-conj-reg", "grc-conj", "grc-conj-έω", "grc-conj-ίζω",
                     "grc-conj-άζω", "grc-conj-όω", "grc-conj-aorist-blank-middle"), "Conjugation"),
    "la-ndecl": "Declension", "la-adecl": "Declension", "la-decl-gerund": "Declension",
    "la-vul-decl-3rd": "Declension", "la-conj": "Conjugation", "PItR-conj": "Conjugation",
    "la-vul-conj-1st": "Conjugation", "la-vul-conj-3rd": "Conjugation",
    "la-vul-conj-4th": "Conjugation", "la-vul-conj-4th-esco": "Conjugation",
}

RELATIONS = {
    "synonyms": "Synonyms", "antonyms": "Antonyms", "hypernyms": "Hypernyms",
    "hyponyms": "Hyponyms", "coordinate_terms": "Coordinate terms",
    "holonyms": "Holonyms", "meronyms": "Meronyms", "abbreviations": "Abbreviations",
    "derived": "Derived terms", "related": "Related terms", "proverbs": "Proverbs",
}


def table_section(record):
    kinds = {TABLE_SECTIONS[t["name"]] for t in record.get("inflection_templates", [])}
    if not kinds:
        # Tables assembled from tagged cells have no template call.
        kinds = {f["source"].capitalize() for f in record["forms"] if f.get("source")}
    if len(kinds) != 1 or not kinds <= {"Conjugation", "Declension", "Inflection"}:
        raise ValueError("Review table labels for " + record["word"])
    return kinds.pop()


def annotated_term(term):
    # Keep the supplied spelling, qualifiers and gloss. _dis1 scores are
    # not explicit sense links and must never assign a term to a definition.
    word = term.get("form") or term.get("word", "")
    notes = [tag.replace("-", " ") for tag in term.get("tags", []) if tag != "alternative"]
    notes.extend(term.get("raw_tags", []))
    for key in ("alt", "roman", "sense", "translation", "english", "extra"):
        if term.get(key) and term[key] not in notes:
            notes.append(term[key])
    return word + (" (" + ", ".join(notes) + ")" if notes else "")


def descendants(rows):
    result = []
    for row in rows:
        children = descendants(row.get("descendants", []))
        if row.get("word") or children:
            result.append([row["lang"], annotated_term(row), children])
    return result


def sections(record, senses, paradigms):
    result = {}
    alternatives = [annotated_term(f) for f in record.get("forms", [])
                    if "alternative" in f.get("tags", []) and not f.get("source")]
    if alternatives:
        result["alternatives"] = alternatives
    if paradigms:
        result["table_section"] = table_section(record)
    groups = {}
    for field, label in RELATIONS.items():
        # Zero denotes an article-level list. Number other lists in the
        # same order as the retained definitions, never the discarded senses.
        for number, part in enumerate([record, *senses]):
            if part.get(field):
                terms = [annotated_term(term) for term in part[field]]
                groups.setdefault(label, []).append([number, terms])
    if groups:
        result["relations"] = groups
    tree = descendants(record.get("descendants", []))
    if tree:
        result["descendants"] = tree
    return result


def project(d, senses, expanded, stats, calls=None):
    title = d.get('original_title', d['word'])
    headings = [h['expansion'] for h in d.get('head_templates', []) if h.get('expansion')]
    ipa = list(dict.fromkeys((s.get("note") or ", ".join(s.get("tags", [])), s["ipa"])
                             for s in d.get('sounds', []) if s.get('ipa')))
    if calls is None:
        calls = [invocation(d, t) for t in d.get('inflection_templates', [])]
    paradigms = [expanded[key] for key in calls]
    if paradigms:
        stats["with_template"] += 1
    elif any(a.get('source') for a in d.get('forms', [])):
        paradigms = [tables.supplied(d["forms"])]
        stats["without_invocation"] += 1
    etymology = d.get("etymology_text", "")
    if etymology:
        stats['with_etymology'] += 1
    participles = {"la-part", "sa-part", "sa-participle", "grc-part-1&2", "grc-part-1&3"}
    pos = "part" if participles & head_types(d) else d["pos"]
    head = d['word'] if d.get("lang_code") in ("grc", "sa") else display_head(d)
    return dict(head=head, title=title, pos=pos, heading=headings, ipa=ipa,
                etymology=etymology, links=d.get('etymology_links', []), number=d.get("etymology_number"),
                glosses=[s.get('raw_glosses') or s['glosses'] for s in senses],
                ids=[s['id'] for s in senses], tables=paradigms, **sections(d, senses, paradigms))


def separate_tree(d, entry):
    # Use the template's own exact expansion. Its optional metadata after
    # the glossary link isn't part of the visible text. Do not infer edges.
    text = entry["etymology"]
    if "Etymology tree\n" not in text:
        return
    for template in d.get("etymology_templates", []):
        if template["name"] not in {"ety", "etymon"}:
            continue
        expansion = template.get("expansion", "").partition("\n[")[0]
        if expansion.startswith("Etymology tree\n") and expansion in text:
            before, _, after = text.partition(expansion)
            entry["tree"] = expansion.split("\n")[1:]
            entry["etymology"] = "\n".join(part.strip() for part in (before, after) if part.strip())
            return
    raise ValueError("Unrecognized etymology tree on " + entry["title"])


def repair(entry):
    # Exact snapshot-specific transcription fixes, verified at each source URL
    # in NOTICE.md. Never generalize broken markup into a lookup rule.
    title = entry['title']
    if title == 'properantia':
        entry['etymology'] = entry['etymology'].removeprefix(
            'properantia\n# nominative/accusative/vocative neuter plural of properāns\n')
    if title == 'Memphis':
        entry['etymology'] = entry['etymology'].replace('[[mn-nfr|', 'mn-nfr')
        entry['tree'] = [line.replace('[[mn-nfr|', 'mn-nfr') for line in entry['tree']]
        entry['links'] = [p for p in entry['links'] if p[0] != '[[mn-nfr|']
    if title == 'Reconstruction:Latin/fagina':
        entry['etymology'] = entry['etymology'].replace(
            '[[:Unsupported titles/`lsqb``lsqb``lsqb`mustela`rsqb``rsqb``rsqb` *fagina#Latin|[mūstēla] *fāgīna]]',
            '[mūstēla] *fāgīna')
        entry['links'] = [p for p in entry['links'] if p[0] != '[[[mūstēla']
    for key, glosses in zip(entry['ids'], entry['glosses']):
        if key == 'en-coeliger-la-adj-uSvwemoq':
            glosses[0] = 'alternative form of caeliger (“heaven supporting”)'
        if key == 'en-dulcamara-la-noun-AsAWAL-o':
            glosses[0] = glosses[0].replace('[[climbing nightshade[[', 'climbing nightshade')
        if key == 'en-extra_omnes-la-phrase-TNgSXtU~':
            glosses[0] = glosses[0].replace('[[[else]]]', '[else]')


def freeze(output):
    with open(SOURCE/'decisions.tsv', encoding='utf-8') as f:
        decisions = {r['sense_id']:r['action'] for r in csv.DictReader(f, delimiter='\t')}
    seen = set()
    stats = collections.Counter()
    with open('rendered.jsonl', encoding='utf8') as f:
        expanded = {(title, spec):data for title, spec, data in map(json.loads, f)}
    stats["distinct_calls"] = len(expanded)
    entries = []
    with open("pool.jsonl", encoding="utf-8") as src:
        for d in map(json.loads, src):
            seen.update(s['id'] for s in d['senses'] if s['id'] in decisions)
            senses = [s for s in d['senses'] if (s.get('glosses') or s.get("raw_glosses"))
                      and lexical(d, s, decisions)]
            if not senses:
                continue
            item = project(d, senses, expanded, stats)
            if item["tables"] and not all(item["tables"]):
                raise ValueError(d["word"])
            separate_tree(d, item)
            repair(item)
            if "tree" in item:
                stats["with_tree"] += 1
            entries.append(item)
            stats["records"] += 1
            stats["senses"] += len(senses)
    if seen != decisions.keys():
        raise ValueError("Unmatched decisions", decisions.keys() - seen)
    with open(output, 'wb') as out, gzip.GzipFile(filename='', mode='wb', fileobj=out, mtime=0, compresslevel=6) as g:
        for entry in sorted(entries, key=lambda r:r['title'].lower()):
            g.write(json.dumps(entry, ensure_ascii=False, separators=(',', ':')).encode() + b'\n')
    print(dict(stats))
    print(hashlib.sha256(output.read_bytes()).hexdigest(), output)


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--workers', type=int, default=4)
    cli.add_argument('--output', type=Path, default=Path('latin-20261001.jsonl.gz'))
    args = cli.parse_args()
    for filename, sha in INPUTS.items():
        if hashlib.sha256(Path(filename).read_bytes()).hexdigest() != sha:
            raise ValueError('Snapshot mismatch: ' + filename)
    generate(args.workers)
    freeze(args.output)
