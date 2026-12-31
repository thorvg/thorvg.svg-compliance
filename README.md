[![Corpus licenses](https://img.shields.io/badge/licences-per_corpus-green.svg?style=flat)](CORPORA.md#licensing)
[![Wikipedia](https://img.shields.io/badge/Wikipedia-000000?style=flat&logo=wikipedia&logoColor=white)](https://en.wikipedia.org/wiki/Thor_Vector_Graphics)
[![Discord](https://img.shields.io/badge/Community-5865f2?style=flat&logo=discord&logoColor=white)](https://discord.gg/n25xj6J6HM)
[![OpenCollective](https://img.shields.io/badge/OpenCollective-84B5FC?style=flat&logo=opencollective&logoColor=white)](https://opencollective.com/thorvg)

# ThorVG SVG Compliance

<p align="center">
  <img width="550" height="auto" src="https://raw.githubusercontent.com/thorvg/thorvg.site/main/readme/logo/animated_brand.svg" alt="ThorVG">
</p>

Check how [ThorVG](https://github.com/thorvg/thorvg) renders SVGs from public test
suites against reference images and Chrome/Skia. The web report shows test
results, reference images, and visual diffs.

## View the report

[Open the live report](https://thorvg.github.io/thorvg.svg-compliance/).
Choose a test set, expand a category and select a count to see its cases.
The result filters also work across sets. Each failure shows its likely cause
and review evidence when available.

Results are checked in. Run `python3 -m http.server 8000` from the repository root
and open [localhost:8000](http://localhost:8000).

## Update the report

On Ubuntu 24.04 (Python 3.12+):

```bash
sudo apt-get update
sudo apt-get install -y git g++ pkg-config python3 meson ninja-build python3-pil \
  libfreetype-dev libfontconfig1-dev
python3 scripts/update.py
```

The updater fetches and builds ThorVG and its converter in `.cache/`, then updates
the report using corpus revisions pinned in [config/suites.json](config/suites.json)
to match the reviewed [baseline metadata](baselines/index.json). Weekly runs update
ThorVG against these fixed corpora. To update a corpus, review its Chrome snapshots
and source hashes and update the baseline metadata and corpus pin together.

```bash
python3 scripts/update.py --thorvg /path/to/thorvg
python3 scripts/update.py --svg2png /usr/local/bin/tvg-svg2png --offline
python3 scripts/update.py --help
```

`--offline` requires cached sources. `--svg2png` uses an installed converter and
skips building; keep its CLI Tools `fonts/PublicSans-Regular.ttf` available.
The standalone converter uses ThorVG's PNG saver. The updater builds it with
PNG saving and SVG, TTF, OTF, PNG and JPEG loading enabled. It installs the CLI
font under the local cache and checks a red rectangle before rendering.
Font-family matching and CJK output depend on additional converter font support.

## Results

- **PASS / FAIL:** visual thresholds met / mismatch or rendering error.
- **SKIP:** unsuitable baseline; excluded from `PASS / (PASS + FAIL)`.
- Suites use different references; the rates are not a combined SVG compliance score.

See [test sources and comparison rules](CORPORA.md) and [thresholds](config/suites.json).
Download [JSON](data/results.json) or [CSV](data/results.csv);
[summary.json](data/summary.json) records counts and revisions.

### Feature coverage

Each test has one primary `category/feature`. The resvg directory pair supplies
the default. [config/features.json](config/features.json) maps every WPT and
Tiny case explicitly and overrides selected resvg cases. Keys use the suite ID
and complete relative test path. Keep these mappings in sync with corpus pins.
Elements are searchable secondary tags and never contribute extra counts.
The per-suite category and feature rows in `data/summary.json` store pass rates
as fractions, with null when there are no evaluated cases.

### Review failures

The initial review for ThorVG `75f0860b9299` is a first-pass diagnosis.
It used the loader and builder source, input markup, image comparisons and
targeted rerenders on temporary copies. A no-change probe shows that removing
the indicated construct did not affect the rendered pixels. Text proximity
measures differing pixels within a six-pixel square radius of pixels affected
by removing text. Nonwhite area counts pixels at least 20 levels away from
white in any RGB channel. Font probes substituted Noto Sans for Public Sans.
These observations are leads for investigation. They do not change scores.

[Analysis records](data/analysis.json) are public and keyed by suite/test path.
The updater keeps them across FAIL and SKIP and removes them on PASS. A later
regression starts pending review. To add or correct records, run from the root
after regenerating the report.

```bash
mkdir -p .cache
python3 scripts/analysis.py > .cache/pending.json
# Use scripts/analysis-prompt.md and review the proposed JSON batch.
python3 scripts/analysis.py --apply .cache/reviews.json
git diff -- data/analysis.json
```

The listing excludes reviewed
failures. To correct an existing record, supply its full key and replacement
cause and note in the same batch format. The importer accepts only current
failures, stamps the date and renderer revision, and validates the entire batch
before replacing the file. Publish the updated `data/analysis.json` with the
report. No rerender is needed for a review alone.

## Maintenance

Run `python3 -m unittest scripts/test_update.py` for updater checks.
[GitHub Actions](.github/workflows/update-report.yml) updates the report weekly or on manual dispatch.

Project code is [MIT licensed](LICENSE); test assets and fonts retain their
[upstream licenses](CORPORA.md).
