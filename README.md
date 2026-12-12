# Market Dashboard

A static website with three tabs: Markets, Headlines and Careers. A script collects the data and the site displays it. Visitors need no login and their browsers never contact the data providers.

## Use it on your own computer

1. Open this folder in File Explorer, click the address bar, type `powershell` and press Enter. That opens PowerShell in the right folder. Then refresh the data (about a minute):

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\update.ps1
   ```

2. Double-click `site\index.html`.

## Share it as a link that updates itself

This uses GitHub, which runs the refresh and hosts the page for free. **The page and the files in the repository will be public.**

1. Sign in at github.com and create a **public** repository with a README. Free accounts need a public repository for Pages.
2. In the repository, open Settings > Pages and set Source to **GitHub Actions**.
3. On the Code tab, choose Add file > Upload files, and drag in everything from this folder except `cache` and `site/data`. Include the `.github` folder. Commit to `main`.
4. Open the Actions tab. "Update dashboard" starts by itself, and the finished run shows your link.

After that it refreshes about every 30 minutes on weekdays and every 6 hours at weekends. GitHub pauses schedules in public repositories after about 60 days without activity, and the Actions tab has a button to resume.

### Turn on credit spreads

The investment grade and high yield rows show n/a until you add a free key:

1. Request a key at https://fred.stlouisfed.org/docs/api/api_key.html
2. In the repository, go to Settings > Secrets and variables > Actions, and add a secret named `FRED_API_KEY`.

Never put the key in a file.

## Update the careers list

Once a month:

1. Run `powershell -ExecutionPolicy Bypass -File .\check-careers.ps1`. It lists each link as LIVE, GONE or BY HAND.
2. Edit `config/careers.json`. Change `status`, `deadline` and `verified`, or copy an entry to add a new one.
3. Run `update.ps1`, or commit and push if the site is on GitHub.

The site marks a role Closed once its posting end date passes, and flags any entry not verified in the last 30 days. It does not find new roles.

## Replace a data source

Each provider has its own file in `lib`. To switch, rewrite the function that fetches data and return the same shape: a list of `d` (date, yyyy-MM-dd) and `v` (value or null). Then update `source` and `symbol` in `config/instruments.json`. Nothing on the site changes.

Instruments and news feeds are also listed in `config/instruments.json`.

## Things to know about the data

- **Currencies.** Yahoo's daily currency "close" is really the start-of-day price. The script corrects this by using the next session's open, so changes land on the right day.
- **Futures near expiry.** The daily series follows the front-month contract. When Yahoo's quote has moved to a later contract, the row shows that price too.
- **Timing.** Values are delayed or end of day. Do not use them for trading.
- **Failed sources.** The last good value stays, marked Stale. Everything else keeps updating.

Run `tests/run-tests.ps1` after changing any calculation.

## Review before sharing widely

These terms have not been reviewed for you. Read them, or ask your compliance team, before sharing beyond a small group or using the site commercially.

| Source | What to check |
|---|---|
| Yahoo Finance | The chart address is unofficial and undocumented. Check Yahoo's terms on redistribution. This is the biggest risk for a public site, and index and exchange data can also need licences from their owners. |
| WSJ (Dow Jones) and FT | Check each publisher's RSS and copyright terms for public or commercial display of headlines. |
| US Treasury | Public government data. |
| FRED | Check the API terms. The spread series belong to ICE BofA and carry their own restrictions. |
| Employer sites | Entries are short factual summaries with links. Keep them that way. |
