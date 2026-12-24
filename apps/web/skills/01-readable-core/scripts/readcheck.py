#!/usr/bin/env python3
"""Hints for working texts in Russian and English. Reads one Markdown file, changes nothing.

Usage: python3 readcheck.py [--type task|page|runbook|note|letter|slides|deck] FILE   ("-" reads stdin)
Exit code: 0 when the file was read, 2 when it could not be. Hints are not errors.
Thresholds are working values chosen by us, not findings of research.
"""
import argparse
import re
import sys

SENTENCE_WORDS = 35
SHOWN_SENTENCES = 5
SECTION_WORDS = 300
SLIDE_WORDS = 40
RU_WPM, EN_WPM = 170, 238
MAX_LINE = 20000

FLAGS = re.IGNORECASE
RULES = [
    ("no measure: give a number, an example or a list", re.compile(
        r"\b(?:быстр(?:о|ее)|удобн(?:о|ее)|корректно|оптимально|своевременно|по возможности|при необходимости|как обычно"
        r"|как можно скорее|срочно|и т\. ?д\.|в целом|user[- ]friendly|as soon as possible|asap|if needed|if necessary"
        r"|as appropriate|and so on|etc\.)", FLAGS)),
    ("result is hidden: name what will exist", re.compile(
        r"\b(?:проработать|актуализировать|обеспеч(?:ить|им|ит)|заняться|look into|deal with)\b", FLAGS)),
    ("noun instead of a verb", re.compile(
        r"\b(?:осуществ\w+|производится|произвести|проведени[ея]|perform an?|carry out an?|carried out|conduct an?)\b", FLAGS)),
    ("empty official word", re.compile(
        r"\b(?:данн(?:ый|ая|ое|ого|ому|ом|ой)|вышеуказанн\w+|является|в рамках|в целях|in order to|aforementioned)\b", FLAGS)),
    ("reader must look elsewhere: repeat the fact or link to it", re.compile(
        r"\b(?:см\. выше|см\. ниже|как обсуждали|see above|see below|as discussed)", FLAGS)),
    ("trace of the author's work", re.compile(
        r"\b(?:я проанализировал\w*|вот обновл[её]нн\w+|в данном документе|в этом документе|I analy[sz]ed|updated version"
        r"|this document describes)\b", FLAGS)),
    ("link text does not name the target", re.compile(r"\[(?:здесь|тут|сюда|ссылка|here|link|click here)\]\(", FLAGS)),
]
CHANCE = re.compile(r"\b(?:вероятно|возможно(?! \w+ть)|скорее всего|маловероятно|не исключено|likely|unlikely|probably|possibly)\b", FLAGS)
CHANCE_NUMBER = re.compile(r"\d\s*(?:%|[–-]\s*\d+\s*%)|\b\d+ (?:из|of) \d+|не оценен|not estimated|не проверен|not checked", FLAGS)
EMPTY_HEADING = re.compile(
    r"^(?:введение|общее|общие сведения|общая информация|прочее|разное|анализ|обзор|результаты"
    r"|introduction|general|general information|overview|misc|other|analysis|results)$", FLAGS)
BAD_TITLE = re.compile(r"^(?:проблема|вопрос|доработать|срочно|problem|issue|improve|urgent)\b", FLAGS)
HINT = re.compile(r"(?<![\w<])<(?:…|\.\.\.|[^\W\d_][^<>\n]{0,120})>|^\W*…\W*$|\bTODO\b|\bTBD\b")
COMMENT = re.compile(r"<!--.*?(?:-->|\Z)", re.DOTALL)
HTML = re.compile(r"</?[a-z][a-z0-9]{0,15}(?:\s+[a-z-]+=(?:\"[^\"<>]{0,300}\"|'[^'<>]{0,300}'))*\s*/?>")
HTML_NAMES = re.compile(
    r"^</?(?:a|abbr|b|blockquote|br|code|dd|del|details|div|dl|dt|em|figure|figcaption|h[1-6]|hr|i|img|ins|kbd|li|ol|p|pre"
    r"|q|s|samp|section|small|span|strong|sub|summary|sup|table|tbody|td|tfoot|th|thead|tr|u|ul|var)\b")
LINK = re.compile(r"!?\[([^\[\]\n]{0,300})\]\([^()\s]{0,500}(?:\s\"[^\"\n]{0,200}\")?\)")
QUOTED = re.compile(r"«[^«»\n]{0,300}»|“[^“”\n]{0,300}”")
WORD = re.compile(r"[^\W_]+(?:[-'’][^\W_]+)*")
ABBR = re.compile(r"\b(?:т\. ?д|т\. ?е|т\. ?п|т\. ?к|см|стр|рис|руб|тыс|e\.g|i\.e|etc|vs|fig|no)\.", FLAGS)
FENCE = re.compile(r"^\s{0,3}(`{3,}|~{3,})(.*)$")
HEADING = re.compile(r"^(#{1,6})\s+(.*?)\s*#*$")
TITLE_FIELD = re.compile(r"^\W*(?:заголовок|title)\W*:\s*(.+)$", FLAGS)
FIELD = re.compile(r"^(?:\*\*)?[^\W\d_][^:.!?\n]{0,40}:(?:\*\*)?(?:\s|$)")
ITEM = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)")


def label(names):
    """A label at the start of a line or a sentence: "Owner: …", "**In short.** …", "## Done when"."""
    return re.compile(r"(?:^|[·.|]\s*)[\s>#*_-]*(?:\[[ x]\]\s*)?(?:" + names + r")\b", FLAGS | re.MULTILINE)


NEED = {
    "task": [("how to tell it is done", label(
        r"готово|должно быть|нужно|результат|что должно|поймём|что система делает|done|should be|needed|result|expected|we will know|what the system does"))],
    "page": [("an owner", label(r"владелец|ответственн\w+|owner")), ("the date it was checked", label(r"проверено|checked"))],
    "runbook": [("whom to call", re.compile(r"звон|напишите|пишите|\bcall\b|write to|contact", FLAGS))],
    "note": [("a request or recommendation", re.compile(
        r"рекоменд|предлага|прош[уе]|нужно от вас|recommend|propose|suggest|please|needed", FLAGS))],
    "letter": [("a request", re.compile(r"прош[уе]|выберите|ответьте|нужно|please|reply|could you", FLAGS)),
               ("a date", re.compile(
                   r"\b\d{1,2}(?:[./]\d|\s+[а-яa-z]{3,})|понедельник|вторник|сред[ыу]|четверг|пятниц"
                   r"|monday|tuesday|wednesday|thursday|friday", FLAGS))],
    "slides": [],
    "deck": [],
}
MAX_WORDS = {"page": 500, "note": 350, "letter": 100}


def prose_lines(text):
    """Return [(number, line)] without front matter, comments, code and tables."""
    text = COMMENT.sub(lambda m: "\n" * m.group(0).count("\n"), text)
    lines = text.splitlines()
    start = 0
    if lines and lines[0].strip() == "---":
        for i, line in enumerate(lines[1:], 1):
            if line.strip() == "---":
                start = i + 1
                break
    result, fence = [], ""
    for number, line in enumerate(lines[start:], start + 1):
        line = line[:MAX_LINE]
        mark = FENCE.match(line)
        if fence:
            if mark and mark.group(1).startswith(fence) and not mark.group(2).strip():
                fence = ""
            continue
        if mark:
            fence = mark.group(1)
            continue
        if not line.lstrip().startswith("|"):
            result.append((number, line))
    return result


def clean(line):
    line = re.sub(r"`[^`]*`", "code", line)
    line = LINK.sub(r"\1", line)
    return re.sub(r"https?://\S+", "link", line)


def sentences(paragraph):
    text = ABBR.sub(lambda m: m.group(0).replace(".", "․"), paragraph)
    text = re.sub(r"([.!?…:])[*_]{1,3}(?=\s|$)", r"\1", text)
    return [s for s in re.split(r"(?<=[.!?…])\s+", text) if s.strip()]


def count(text):
    return len(WORD.findall(text))


def check(text, kind=None):
    hints = []

    def add(number, what, found=""):
        hints.append((number, what, found.strip()[:70]))

    lines = prose_lines(text)
    headings, blocks, block, sizes = [], [], [], []
    title = None
    for number, line in lines:
        head = HEADING.match(line)
        item = ITEM.match(line)
        if head:
            headings.append((number, len(head.group(1)), clean(head.group(2)).strip("* ")))
            sizes.append(0)
            title = title or headings[-1][2]
        elif sizes:
            sizes[-1] += count(clean(line))
        named = TITLE_FIELD.match(line)
        if named and title is None:
            title = clean(named.group(1)).strip("* ")
        if head or not line.strip() or item or FIELD.match(line):
            if block:
                blocks.append(block)
            block = []
        if not head and line.strip():
            block.append((number, item.group(1) if item else line.strip()))
    if block:
        blocks.append(block)

    for number, line in lines:
        plain = re.sub(r"`[^`]*`", "code", line)
        spoken = QUOTED.sub("«»", plain)
        for what, pattern in RULES:
            for found in pattern.finditer(plain if "link" in what else spoken):
                add(number, what, found.group(0))
        bare = HTML.sub(lambda m: "" if HTML_NAMES.match(m.group(0)) else m.group(0), plain)
        bare = re.sub(r"<https?://[^\s<>]*>|<[^\s<>@]{1,100}@[^\s<>]{1,100}>", "", bare)
        if ITEM.match(bare) and ITEM.match(bare).group(1).strip() == "…":
            add(number, "unfilled hint", "…")
            continue
        for found in HINT.finditer(bare):
            add(number, "unfilled hint", found.group(0))

    words, long_ones, longer = 0, [], 0
    for block in blocks:
        paragraph = clean(" ".join(line for _, line in block))
        words += count(paragraph)
        for sentence in sentences(paragraph):
            size = count(sentence)
            if size > SENTENCE_WORDS:
                long_ones.append((size, block[0][0], sentence))
            chance = CHANCE.search(QUOTED.sub("«»", sentence))
            if chance and not CHANCE_NUMBER.search(sentence):
                add(block[0][0], "chance without a number: add it only if the source gives one", chance.group(0))
    long_ones.sort(key=lambda one: (-one[0], one[1]))
    for size, number, sentence in long_ones[:SHOWN_SENTENCES]:
        add(number, f"{size} words in a sentence: two thoughts or an insertion?", sentence)
    longer = len(long_ones) - SHOWN_SENTENCES

    for (number, level, name), size in zip(headings, sizes):
        if EMPTY_HEADING.match(re.sub(r"^\d+(?:\.\d+)*[.)]?\s+", "", name).rstrip(":. ")):
            add(number, "heading does not say what is inside", name)
        if size > SECTION_WORDS:
            add(number, f"{size} words without a subheading", name)
        if kind in ("slides", "deck") and level <= 2 and count(name) < 3:
            add(number, "headline is a topic, not a conclusion", name)
        if kind == "slides" and level <= 2 and size > SLIDE_WORDS and not re.match(r"приложение|appendix", name, FLAGS):
            add(number, f"{size} words on a slide to be shown", name)

    first = headings[0][0] if headings else 1
    if title:
        length = count(title)
        if kind == "task" and not 3 <= length <= 20:
            add(first, f"title of {length} words", title)
        if kind == "task" and BAD_TITLE.match(title):
            add(first, "title does not say what breaks or changes", title)
        if kind in ("page", "runbook") and len(title) > 65:
            add(first, f"title of {len(title)} characters", title)
    elif kind and kind != "letter" and words > 40:
        add(1, "no heading")
    for what, pattern in NEED.get(kind, []):
        if "date it was checked" in what and re.search(r"не назначен|not set", text, FLAGS):
            continue
        if not pattern.search(text):
            add(1, "not found: " + what)
    if words > MAX_WORDS.get(kind, 10 ** 9):
        add(1, f"{words} words, the usual limit is {MAX_WORDS[kind]}: cut, or keep if every condition is needed")
    return words, sorted(hints), max(0, longer)


def main():
    parser = argparse.ArgumentParser(description="Hints for working texts, Russian and English")
    parser.add_argument("file")
    parser.add_argument("--type", choices=sorted(NEED), dest="kind")
    args = parser.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    try:
        if args.file == "-":
            text = sys.stdin.read()
        else:
            with open(args.file, encoding="utf-8-sig") as source:
                text = source.read()
    except (OSError, UnicodeDecodeError) as error:
        print(f"cannot read {args.file}: {error}", file=sys.stderr)
        return 2
    words, hints, longer = check(text, args.kind)
    russian = len(re.findall(r"[а-яё]", text, FLAGS)) > len(re.findall(r"[a-z]", text, FLAGS))
    minutes = max(1, round(words / (RU_WPM if russian else EN_WPM)))
    print(f"{words} words without tables and code, about {minutes} min to read; hints: {len(hints)}")
    for number, what, found in hints:
        print(f"  line {number}: {what}" + (f" [{found}]" if found else ""))
    if longer:
        print(f"  and {longer} more sentences over {SENTENCE_WORDS} words")
    return 0


if __name__ == "__main__":
    sys.exit(main())
