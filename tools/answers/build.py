"""Builds the answer pages in content/ into the static site. See README.md."""
import html
import json
import re
from datetime import date
from pathlib import Path

HERE = Path(__file__).parent
PUBLIC = HERE.parents[1] / "site/public"
SITE = "https://getpaydayplanner.com"
SHELL = PUBLIC / "answers/20-an-hour-is-how-much-a-year/index.html"  # shared nav, phone frame, app card, footer
GROUPS = {"paychecks": "Paychecks & pay", "budgeting": "Budgeting", "saving": "Saving", "investing": "Investing",
          "taxes": "Taxes, tips & side income", "rent": "Rent, credit & debt"}


def esc(text):
    return html.escape(text, quote=True)


def between(text, start, end):
    i = text.index(start)
    return text[i:text.index(end, i) + len(end)]


def long_date(iso):
    d = date.fromisoformat(iso)
    return f"{d:%b} {d.day}, {d.year}"


def load(path):
    head, body = path.read_text().split("\n---\n", 1)
    page = json.loads(head)
    page["slug"], page["body"] = path.stem, body.strip()
    if len(page["title"]) > 60 or len(page["description"]) > 155:
        raise SystemExit(f"{path.name}: title or description too long")
    if page["group"] not in GROUPS:
        raise SystemExit(f"{path.name}: unknown group {page['group']}")
    return page


def render(page, shell):
    url = f"{SITE}/answers/{page['slug']}/"
    title, desc = esc(page["title"] + " | Payday Planner"), esc(page["description"])
    store = between(shell, '<a class="appstore "', "</a>")
    phone = between(shell, '<div class="phone ">', '<img src="../../img/screen-')

    def app(match):
        screen, eyebrow, heading, text = match.group(1).split("|")
        return (f'<div class="inapp">{phone}{screen}.jpg" alt="Payday Planner app, {esc(heading)}" loading="lazy"></div></div>'
                f'<div><div class="eyebrow green">{eyebrow}</div><h3>{heading}</h3><p>{text}</p>{store}</div></div>')

    body = re.sub(r"\{\{app\|(.+?)\}\}", app, page["body"], flags=re.S)
    words = len(re.sub(r"<[^>]+>", " ", body).split())
    schema = {"@context": "https://schema.org", "@graph": [
        {"@type": "Article", "headline": page["question"], "description": page["description"], "url": url,
         "datePublished": page["published"], "dateModified": page["updated"], "image": f"{SITE}/img/icon.png",
         "author": {"@type": "Organization", "name": "Payday Planner", "url": SITE + "/"},
         "publisher": {"@type": "Organization", "name": "Payday Planner", "url": SITE + "/"}},
        {"@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in page["faq"]]}]}
    split = "".join(f"<div><small>{k}</small><b>{v}</b></div>" for k, v in page["split"])
    toc = "".join(f'<li><a href="#{i}">{t}</a></li>' for i, t in page["toc"])
    related = "".join(f'<a href="{href}">{t}</a>' for href, t in page["related"])
    sources = "".join(f'<li><a href="{esc(u)}" rel="noopener">{t}</a></li>' for t, u in page["sources"])
    nav = between(shell, '<nav class="nav solid">', "</nav>")
    card = between(shell, '<div class="appcard">', "No bank login · Data Not Collected</div></div>")
    tail = shell[shell.index('<div class="mobilebar">'):]
    return f"""<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{url}">
<meta name="apple-itunes-app" content="app-id=6825474971">
<meta property="og:title" content="{title}"><meta property="og:description" content="{desc}"><meta property="og:type" content="article"><meta property="og:url" content="{url}"><meta property="og:image" content="{SITE}/img/icon.png">
<meta name="twitter:card" content="summary">
<link rel="icon" href="../../img/icon.png"><link rel="stylesheet" href="../../site.css">
<script type="application/ld+json">{json.dumps(schema, ensure_ascii=False).replace("</", "<\\/")}</script>
</head><body>{nav}
<main class="article"><div class="wrap">
<article>
<div class="crumbs"><a href="../">Money answers</a><span>/</span><a href="../#{page['group']}">{GROUPS[page['group']]}</a></div>
<h1>{page['question']}</h1>
<div class="meta"><img src="../../img/icon.png" alt=""><span>By Payday Planner</span><span>·</span><span>Updated {long_date(page['updated'])}</span><span>·</span><span>{max(2, round(words / 220))} min read</span></div>

<div class="answer"><div class="eyebrow">Short answer</div>
<div class="big">{page['big']}</div>
<p>{page['answer']}</p>
<div class="split4">{split}</div>
</div>
<p class="note">{page['note']}</p>

<div class="prose">
{body}

<h2 id="sources">Sources</h2>
<ul class="sources">{sources}</ul>

<div class="related"><div class="eyebrow muted" style="margin-bottom:10px">Related answers</div>{related}</div>
</div>
</article>
<aside><div class="sticky">
{card}
<div class="toc"><div class="eyebrow muted">On this page</div><ol>{toc}</ol></div>
</div></aside>
</div></main>
{tail}"""


def update_index(pages):
    path = PUBLIC / "answers/index.html"
    text = path.read_text()
    for page in pages:
        card = (f'<a href="../answers/{page["slug"]}/" id="{page["slug"]}"><b>{page["question"]}</b>'
                f'<span>{page["card"]}</span><em>Read the full answer →</em></a>')
        old = re.compile(rf'<(a|div)\b[^>]*\bid="{re.escape(page["slug"])}".*?</\1>', re.S)
        if old.search(text):
            text = old.sub(lambda _: card, text, count=1)
        else:
            i = text.index('<div class="qa">', text.index(f'id="{page["group"]}"')) + len('<div class="qa">')
            text = text[:i] + card + text[i:]
    groups = re.split(r'(?=<div class="group" id=)', text)
    total = 0
    for n, part in enumerate(groups[1:], 1):
        count = part.count("</b><span>")
        total += count
        groups[n] = re.sub(r"(\d\d) · \d+ answers", rf"\1 · {count} answers", part, count=1)
    text = "".join(groups)
    text = re.sub(r"Money answers: \d+ paycheck", f"Money answers: {total} paycheck", text)
    text = re.sub(r"Plain answers to (the )?\d+ money questions( people search)?( most)?", f"Plain answers to {total} money questions people search", text)
    text = re.sub(r"(Fifty of the most searched|\d+) questions about paychecks", f"{total} questions about paychecks", text)
    path.write_text(text)
    return total


def update_rest(pages, total):
    ids = set(re.findall(r'id="([^"]+)"', (PUBLIC / "answers/index.html").read_text()))
    for page in pages:
        for href, _ in page["related"]:
            if href.startswith("../#") and href[4:] not in ids:
                raise SystemExit(f"{page['slug']}: related link {href} does not exist")

    home = PUBLIC / "index.html"
    text = re.sub(r"See all \d+ answers", f"See all {total} answers", home.read_text())
    text = re.sub(r"(Fifty|\d+) plain answers to the money questions people search( most)?", f"{total} plain answers to the money questions people search", text)
    home.write_text(text)

    llms = PUBLIC / "llms.txt"
    text = re.sub(r"Money answers \(\d+ common", f"Money answers ({total} common", llms.read_text())
    for page in pages:
        url = f"{SITE}/answers/{page['slug']}/"
        if url not in text:
            text = text.replace("- Privacy policy:", f"- {page['question']} {url}\n- Privacy policy:", 1)
    llms.write_text(text)

    sitemap = PUBLIC / "sitemap.xml"
    text = sitemap.read_text()
    newest = max(p["updated"] for p in pages)
    for loc, day in [(f"{SITE}/answers/", newest)] + [(f"{SITE}/answers/{p['slug']}/", p["updated"]) for p in pages]:
        entry = f"<url><loc>{loc}</loc><lastmod>{day}</lastmod></url>"
        old = re.compile(rf"<url><loc>{re.escape(loc)}</loc>.*?</url>")
        text = old.sub(entry, text) if old.search(text) else text.replace("</urlset>", entry + "</urlset>")
    sitemap.write_text(text)


def main():
    pages = sorted((load(p) for p in (HERE / "content").glob("*.html")), key=lambda p: (p["published"], p["slug"]))
    shell = SHELL.read_text()
    for page in pages:
        out = PUBLIC / "answers" / page["slug"]
        out.mkdir(exist_ok=True)
        (out / "index.html").write_text(render(page, shell))
    total = update_index(pages)
    update_rest(pages, total)
    print(f"{len(pages)} full answer pages built, {total} answers on the index")


if __name__ == "__main__":
    main()
