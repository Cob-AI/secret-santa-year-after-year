# Which Secret Santa tool fits your group?

Choose this app if you run the same exchange every year and want to save work when someone withdraws. A hosted service is usually simpler for a one-off draw, email invitations or wish lists.

ChatGPT assisted with this January 2027 comparison of published features and source code. It covers the tools linked below. Other products may have capabilities their documentation doesn’t describe.

## What stands out

| Capability | Assessment |
| --- | --- |
| Private picks and repeat avoidance | Common. This app blocks known repeats for two years and uses years three through five to break ties. |
| Private requests | Participants can rank people they have gift ideas for. They can also ask to avoid a match. Neither request is guaranteed. |
| History across organizers | The super admin can import history. Members can record swaps themselves. Helpers don’t need the full current draw. |
| Scheduling | A deadline and an optional final hour give people time to change their answer. Waiting for every reply can delay the draw. |
| Late withdrawals | The strongest distinction in this sample. The app separates unavoidable changes from voluntary ones and waits when additional replies could improve a selective redraw. [See a worked example](matching.md#when-one-person-leaves). |

## Where other tools might fit better

- **You want the organizer to resolve individual questions.** [Elfster](https://help.elfster.com/en/articles/11475726-how-do-i-prevent-participants-from-drawing-someone-they-shouldn-t) supports directional restrictions and reuse of a previous exchange. [Organizers can reveal assignments](https://help.elfster.com/en/articles/11500522-how-do-i-see-who-someone-or-everyone-drew). That can simplify support. Our group preferred to keep the organizer surprised.
- **You need firm exclusions or existing wish lists.** [DrawNames](https://www.drawnames.co.uk/features/set-exclusions) prevents the exclusions its tool accepts. [Giftster](https://help.giftster.com/article/4-secret-santa-draw) offers group lists, email notifications and previous-draw exclusions. Here, a participant’s own list of names to avoid is a strong preference.
- **You need a fast fix when someone drops out.** [Secret Santa Organizer](https://www.secretsantaorganizer.com/en/faq) can pass the departing person’s recipient directly to their giver when its rules allow. [Wishpicks](https://docs.wishpicks.com/en/articles/17941685-what-if-someone-drops-out-of-secret-santa) describes changes affecting at most two names during its permitted window. Our [worked example](matching.md#when-one-person-leaves) shows why a straight handoff might break a two-year rule. The tradeoff here is that waiting for volunteers can take time.
- **You want to run your own code.** [GuyLewin’s script](https://github.com/GuyLewin/secret-santa) optimizes historic repeats with far less code. For multiple groups, look at [Flippingeasy](https://github.com/Flippingeasy/secret-santa). For a general-purpose exchange with email and Docker, see [Grumley](https://github.com/Grumley/gift-exchange). [dsanchezcr](https://github.com/dsanchezcr/SecretSanta) is worth considering for a multilingual group.

## How much code would you take on?

Only one of the four other projects measured here has more source code. It needs no npm dependencies for local use, but changing the calendar, permissions or redraw rules takes more care than changing a draw script.

| Project and measured revision | Source files | Approx. KiB | Direct npm dependencies |
| --- | ---: | ---: | ---: |
| [GuyLewin](https://github.com/GuyLewin/secret-santa/tree/fed89dc626b7a26fe0f6f07d393c8dbbcf741ff0) | 1 | 10 | Python script |
| [Grumley](https://github.com/Grumley/gift-exchange/tree/93edd4d846acb259f9641edadfff67668447061d) | 56 | 174 | 25 |
| [Flippingeasy](https://github.com/Flippingeasy/secret-santa/tree/16c3478b9466a067a3173294dde3ac63a579d0a4) | 57 | 211 | 11 |
| [This project, v0.1.0](https://github.com/Cob-AI/secret-santa-year-after-year/tree/v0.1.0) | 47 | 353 | 3 declared, 0 to run locally |
| [dsanchezcr](https://github.com/dsanchezcr/SecretSanta/tree/eba6457a6116af4bfbad5918e32b7f13728b54ce) | 117 | 1,164 | 53 |

We added up Git file sizes for JS, TS, JSX, TSX, MJS, CJS, Python, CSS and HTML at the linked revisions. They exclude tests, type declarations, setup scripts, configuration and installed dependencies. The scopes are GuyLewin’s script, Grumley’s client/src and server, Flippingeasy’s app, components, lib, middleware and instrumentation, this project’s api, lib, client and server.mjs, and dsanchezcr’s src and api/src. Dependency counts use distinct direct dependencies in the relevant npm manifests. The local server and the container run without installing the optional hosting packages. No third-party project was run.

Code size alone can’t predict how easily you or a coding assistant can make changes. For a title, time zone, deadline or supported theme, [edit settings](settings.md). For a new matching rule, [test the solver and validator](../CONTRIBUTING.md) separately.
