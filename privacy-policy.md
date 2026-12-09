# Privacy Policy — Ship Confidence Radar

**Effective date:** 9 December 2026
**App:** Ship Confidence Radar (Atlassian Forge app for Jira)
**Developer:** Denny Ferdiansyah (Oddesting)
**Contact:** virabariq@gmail.com

## What this app does

Ship Confidence Radar answers one question for a Jira release: is it safe
to ship? It computes a 0–100 ship-confidence score from live Jira and
Teamwork Graph data, with a factor-by-factor breakdown and a ranked list
of blockers.

## What data the app reads

The app reads, within the Jira site where it is installed:

- Jira issue data: issue keys, statuses, assignees, and last-updated dates.
- Teamwork Graph data: linked pull requests, deployments, goals, and teams.

Access is read-only. The app never writes to Jira or to the Teamwork Graph,
and it never sends data to any third-party service. There is no analytics,
no tracking, and no advertising.

## What data the app stores

Every computed score is saved as a decision log in Forge storage
(Atlassian-hosted storage, inside the Atlassian cloud). A decision log
contains: the score and band, the six factor values, the ranked blockers
(issue keys), and a timestamp.

The log may include Atlassian account IDs and display names of issue
assignees, because the "Work owned" factor is computed from who owns each
open issue. That information stays in Forge storage and is only visible
to users of the installed site who have permission to view the project.
It is never sold, never shared with third parties, and never leaves
Atlassian's infrastructure.

## Data retention and removal

Decision logs are kept per release scope so a release decision can be
audited later. Uninstalling the app removes its Forge storage, including
all decision logs.

## Changes

If this policy changes, the updated version will be published here.

## Contact

Questions about this policy: virabariq@gmail.com.
