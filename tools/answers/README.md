# Answer pages

`content/<slug>.html` is one answer: a JSON header, a `---` line, then the page body in HTML.
`python3 tools/answers/build.py` builds every page into `site/public/answers/<slug>/`, adds its card to the
answers index, and updates the sitemap, llms.txt and the answer counts. Running it twice changes nothing.

Body shortcut: `{{app|wage|Eyebrow|Heading|Text}}` shows a real app screen from `site/public/img/screen-<name>.jpg`.

Header fields: `question`, `title` (search title, under 60 characters), `description` (under 155), `group` (paychecks,
budgeting, saving, investing, taxes, rent), `published` and `updated` (YYYY-MM-DD), `card` (the short answer on the index),
`big` and `answer` (the short answer box), `split` (up to four label/value pairs), `note`, `faq` (question/answer pairs for
search engines, which must also be answered on the page), `toc`, `related` (slug/text pairs), `sources` (name/url pairs).
