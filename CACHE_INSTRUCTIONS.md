# Cache Generation Instructions

## Quick Start

To generate the cache file for `rawandferal.substack.com`:

```bash
python3 generate-cache.py
```

This will:
1. Fetch the RSS feed from `https://rawandferal.substack.com/feed`
2. Parse it and extract the first 3 articles
3. Save it as `cache/rawandferal.json`

## What the Cache Does

The app tries the live feed first. Only when the default `rawandferal.substack.com` feed cannot load does it use the saved example, showing its saved date in an explicit notice. There is no one-hour cutoff that makes the fallback disappear. Other publications do not use this example cache.

## Updating the Cache

You can update the cache manually by running:

```bash
python3 generate-cache.py
```

Or set up a cron job to update it automatically:

```bash
# Update cache every hour
0 * * * * cd /path/to/substack-print && python3 generate-cache.py
```

## Deploying the Cache

After generating the cache file:

1. Commit it to GitHub:
   ```bash
   git add cache/rawandferal.json
   git commit -m "Update cache for rawandferal"
   git push
   ```

2. The cache will be available via jsDelivr CDN:
   `https://cdn.jsdelivr.net/gh/danielleegan/substack-print@main/cache/rawandferal.json`

## File Format

The cache file is a JSON file with this structure:

```json
{
  "timestamp": 1234567890000,
  "publication": {
    "title": "raw & feral",
    "description": "Publication description",
    "establishedDate": "2020-01-01T00:00:00"
  },
  "articles": [
    {
      "title": "Article Title",
      "content": "<html>...</html>",
      "isFeatured": true
    }
  ]
}
```

