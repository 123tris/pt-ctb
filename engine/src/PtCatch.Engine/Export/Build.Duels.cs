using System;
using System.Collections.Generic;
using System.Linq;
using PtCatch.Engine.Js;
using PtCatch.Engine.Model;
using PtCatch.Engine.World;

namespace PtCatch.Engine.Export;

/// <summary>A duel as duels.mjs duelCopy leaves it: what the later steps read, and the row the site gets.</summary>
internal sealed class Duel
{
    public double Id;
    public bool Ranked;
    public string Status;
    public double? Start, End, Winner;
    /// <summary>Players a side: 1, or 2 or 3 in a team duel.</summary>
    public double Size = 1;
    /// <summary>The winning team of a team duel or a tournament match (0 or 1), else null.</summary>
    public double? Won;
    /// <summary>The two teams' points, for a team duel or a tournament match.</summary>
    public double[] TeamPts;
    /// <summary>The tournament's id, for a tournament match.</summary>
    public double? Tournament;
    /// <summary>The players: two, or every player of a team duel, team 0's first.</summary>
    public DuelSide[] Players;
    /// <summary>Each kept round's map, in order, then the maps a tournament match's teams banned.</summary>
    public readonly List<double> Maps = new();
    public JsNode Node;
}

/// <summary>One of a duel's players.</summary>
internal sealed class DuelSide
{
    public double U, Pts;
    /// <summary>The player's team (0 or 1) in a team duel or a tournament match.</summary>
    public int Team;
    /// <summary>Whether the side carries its rating change (<c>before</c>/<c>after</c>): ranked, not abandoned, both known.</summary>
    public bool Rated;
    public double Before, After;
}

/// <summary>What duels.mjs duelsBlock returns.</summary>
internal sealed record DuelsResult(
    JsNode File, JsNode Pages, Dictionary<double, JsNode> Profiles, List<double> MapIds, List<JsNode> Events, JsNode Summary);

public sealed partial class Build
{
    /// <summary>Duels in duels.json's recent list. Older ones are on their own pages (duels/&lt;n&gt;.json).</summary>
    internal const int RecentDuels = 100;
    /// <summary>Duels on a profile.</summary>
    internal const int ProfileDuels = 20;
    /// <summary>Duel results in the Activity feed at most, newest first.</summary>
    private const int FeedDuels = 60;

    private static readonly string[] DuelStatuses = ["finished", "forfeit", "abandoned"];

    private JsNode duelsFile;
    private JsNode duelPages;
    private readonly List<JsNode> duelEvents = new();
    private JsNode duelsSummary = JsNode.NullValue;

    /// <summary>
    /// Rated 1v1s (tools/lib/duels.mjs duelsBlock): duels.json for Challenges' Duels tab, a file per hundred duels for their
    /// own pages, each duelist's slice on their profile and ranked results for the Activity feed, then the beatmap cache's
    /// tuples for the maps. Nothing until the bot writes a Duels folder.
    /// </summary>
    private void BuildDuels()
    {
        var block = DuelsBlock(bot.Duels, IsPerson);
        duelEvents.AddRange(block.Events);
        duelsSummary = block.Summary;
        if (block.File == null)
        {
            return;
        }
        duelsFile = block.File;
        duelPages = block.Pages;
        FillDuelMaps(duelsFile["maps"]);
        foreach (var (_, page) in JsNode.OrderedProps(duelPages))
        {
            FillDuelMaps(page["maps"]);
        }
        foreach (var (id, slice) in block.Profiles)
        {
            if (id <= int.MaxValue && playerFiles.TryGetValue((int)id, out var file))
            {
                file.Duels = slice;
            }
        }
    }

    /// <summary><c>people.has(id)</c>.</summary>
    private bool IsPerson(double id) => id is >= int.MinValue and <= int.MaxValue && id == Math.Floor(id) && personOf.ContainsKey((int)id);

    /// <summary><c>for (const id in maps) maps[id] = mapTuple(Number(id))</c>.</summary>
    private void FillDuelMaps(JsNode maps)
    {
        foreach (var key in maps.Props.Select(p => p.Key).ToList())
        {
            var id = JsNode.StringToNumber(key);
            maps.Set(key, MapTupleNode(id is >= 0 and <= int.MaxValue && id == Math.Floor(id) ? Row((int)id) : -1));
        }
    }

    // ---- duels.mjs, value by value -------------------------------------------------------------------------------

    private static double? DuelInt(JsNode v) => v.IsSafeInteger ? v.Number : null;

    private static double DuelCount(JsNode v) => v.IsSafeInteger && v.Number >= 0 ? v.Number : 0;

    /// <summary><c>round(n, places)</c>: null for anything but a finite number.</summary>
    private static double? DuelRound(JsNode n, int places = 0) => n.IsNumber && double.IsFinite(n.Number) ? JsMath.Round(n.Number, places) : null;

    /// <summary><c>text(v, max)</c>: a trimmed, non-empty string cut to <paramref name="max"/> UTF-16 units, else null.</summary>
    private static string DuelText(JsNode v, int max = 80)
    {
        if (!v.IsString)
        {
            return null;
        }
        var t = JsString.Trim(v.Text);
        return t.Length == 0 ? null : t.Length > max ? t[..max] : t;
    }

    private static string DuelName(JsNode name, double u) => DuelText(name, 40) ?? "#" + JsMath.ToString(u);

    /// <summary>
    /// <c>mods(v)</c>: one to four two-letter acronyms in capitals ("NM", "HR", "HDHR"; "FM" for a tournament's free mod
    /// slot), else null.
    /// </summary>
    private static string DuelMods(JsNode v)
    {
        if (!v.IsString || v.Text.Length is < 2 or > 8 || v.Text.Length % 2 != 0)
        {
            return null;
        }
        foreach (var c in v.Text)
        {
            if (c is < 'A' or > 'Z')
            {
                return null;
            }
        }
        return v.Text;
    }

    /// <summary><c>ids.includes(v)</c> for a duel's players' osu! ids.</summary>
    private static bool IsOneOf(JsNode v, double[] ids) => v.IsNumber && Array.IndexOf(ids, v.Number) >= 0;

    /// <summary><c>isTeam(v)</c>: a team inside one duel, 0 or 1.</summary>
    private static bool IsTeam(JsNode v) => v.IsNumber && (v.Number == 0 || v.Number == 1);

    /// <summary>A team's number as the site gets it, or null when it isn't 0 or 1.</summary>
    private static JsNode TeamOrNull(JsNode v) => IsTeam(v) ? JsNode.Num(v.Number == 1 ? 1 : 0) : JsNode.NullValue;

    /// <summary><c>slot(v)</c>: a tournament pool's slot ("NM1", "HD2", "FM1", "TB"), else null.</summary>
    private static string DuelSlot(JsNode v)
    {
        if (!v.IsString)
        {
            return null;
        }
        var s = v.Text;
        if (s == "TB")
        {
            return s;
        }
        return s.Length == 3 && s[2] is >= '1' and <= '9' && s[..2] is "NM" or "HD" or "HR" or "DT" or "FM" ? s : null;
    }

    /// <summary>How many play a side, and the tournament's tag (duels.mjs shapeOf); null for no tournament.</summary>
    private readonly record struct DuelShape(double Size, JsNode Tn);

    /// <summary>
    /// How a duel says how many play a side and which tournament match it is, or null when either is there but isn't what
    /// the contract says, which leaves the duel out.
    /// </summary>
    private static DuelShape? DuelShapeOf(JsNode d)
    {
        var s = d["size"];
        if (!s.IsNullish && !(s.IsNumber && s.Number is 1 or 2 or 3))
        {
            return null;
        }
        var size = s.IsNullish ? 1 : s.Number;
        var t = d["tournament"];
        if (t.IsNullish)
        {
            return new DuelShape(size, null);
        }
        if (OsuId(t["id"]) is not double id || OsuId(t["match"]) is not double match)
        {
            return null;
        }
        var round = t["round"];
        var key = round.IsString && round.Text.Length is >= 1 and <= 8 && round.Text.All(c => c is (>= 'a' and <= 'z') or (>= '0' and <= '9'))
            ? round.Text : null;
        return new DuelShape(size, JsNode.Object().Set("id", id).Set("match", match).Set("round", key).Set("name", DuelText(t["name"], 60)));
    }

    /// <summary>
    /// The players of a team duel or a tournament match, team 0's first (each team in the bot's order), or null unless
    /// there are exactly <paramref name="size"/> a team, each one a different player the site can show. No ratings.
    /// </summary>
    private static (DuelSide[] Sides, JsNode Node) DuelTeamSides(JsNode players, double size, Func<double, bool> known)
    {
        if (!players.IsArray || players.Count != 2 * size)
        {
            return (null, null);
        }
        var seen = new HashSet<double>();
        var listed = new List<DuelSide>();
        var names = new Dictionary<double, string>();
        foreach (var p in players.Items)
        {
            if (OsuId(p["osuId"]) is not double u || !known(u) || !seen.Add(u) || !IsTeam(p["team"]))
            {
                return (null, null);
            }
            listed.Add(new DuelSide { U = u, Pts = DuelCount(p["points"]), Team = p["team"].Number == 1 ? 1 : 0 });
            names[u] = DuelName(p["name"], u);
        }
        var sides = listed.Where(p => p.Team == 0).Concat(listed.Where(p => p.Team == 1)).ToArray();
        var each = (int)size;
        if (sides[each - 1].Team != 0 || sides[each].Team != 1)
        {
            return (null, null);
        }
        var node = JsNode.Array(sides.Length);
        foreach (var side in sides)
        {
            node.Add(JsNode.Object().Set("u", side.U).Set("name", names[side.U]).Set("pts", side.Pts).Set("team", side.Team));
        }
        return (sides, node);
    }

    /// <summary>A duel's two teams, team 0 then team 1, with a name and their points; null unless there are two.</summary>
    private static (double[] Pts, JsNode Node) DuelTeams(JsNode teams)
    {
        if (!teams.IsArray || teams.Count != 2)
        {
            return (null, null);
        }
        var pts = new double[2];
        var node = JsNode.Array(2);
        for (var i = 0; i < 2; i++)
        {
            pts[i] = DuelCount(teams[i]["points"]);
            node.Add(JsNode.Object().Set("name", DuelText(teams[i]["name"], 40)).Set("pts", pts[i]));
        }
        return (pts, node);
    }

    /// <summary>A tournament match's roll for first pick: who won it and both rolls (team 0's, then team 1's), or null.</summary>
    private static JsNode DuelRoll(JsNode roll)
    {
        var rolls = roll["rolls"];
        if (!rolls.IsArray || rolls.Count != 2 || !rolls.Items.All(v => v.IsSafeInteger && v.Number is >= 0 and <= 100))
        {
            return JsNode.NullValue;
        }
        return JsNode.Object().Set("won", TeamOrNull(roll["winnerTeam"])).Set("rolls", JsNode.ArrayOf(rolls[0], rolls[1]));
    }

    /// <summary>A tournament match's bans, in order; one that isn't a team, a pool slot and a map is dropped.</summary>
    private static JsNode DuelBans(JsNode bans, List<double> maps)
    {
        var kept = JsNode.Array();
        foreach (var b in bans.Items)
        {
            if (OsuId(b["beatmapId"]) is double map && DuelSlot(b["slot"]) is { } at && IsTeam(b["team"]))
            {
                kept.Add(JsNode.Object().Set("team", TeamOrNull(b["team"])).Set("slot", at).Set("map", map));
                maps.Add(map);
            }
        }
        return kept;
    }

    /// <summary>A duel's two players as the site shows them, or null when it doesn't have exactly two the site can show.</summary>
    private static (DuelSide[] Sides, JsNode Node) DuelSides(JsNode players, Func<double, bool> known, bool ranked)
    {
        if (!players.IsArray || players.Count != 2)
        {
            return (null, null);
        }
        var sides = new DuelSide[2];
        var node = JsNode.Array(2);
        for (var i = 0; i < 2; i++)
        {
            var p = players[i];
            if (OsuId(p["osuId"]) is not double u || !known(u))
            {
                return (null, null);
            }
            var before = DuelRound(p["ratingBefore"]);
            var after = DuelRound(p["ratingAfter"]);
            var side = new DuelSide { U = u, Pts = DuelCount(p["points"]), Rated = ranked && before != null && after != null };
            var o = JsNode.Object().Set("u", u).Set("name", DuelName(p["name"], u)).Set("pts", side.Pts);
            if (side.Rated)
            {
                side.Before = before.Value;
                side.After = after.Value;
                o.Set("before", side.Before).Set("after", side.After).Set("rd", JsNode.NumOrNull(DuelRound(p["rdAfter"])));
            }
            sides[i] = side;
            node.Add(o);
        }
        return sides[0].U != sides[1].U ? (sides, node) : (null, null);
    }

    /// <summary>
    /// A round: its map, the mod the bot rolled it with (null on a wrong map, and on rounds from before the bot wrote it)
    /// and its stars with that mod, the winner (null for a tie or a void round) and both players' scores.
    ///
    /// In a team duel or a tournament match (<paramref name="shape"/>) the round also says which team won it
    /// (<c>won</c>; null for a tie or a void round), <c>winner</c> is null unless it's a 1v1, and the scores are one a
    /// player, in the duel's order of players. A tournament match's round has its pool slot and the team that picked it
    /// too.
    /// </summary>
    private static JsNode DuelRoundCopy(JsNode r, double[] ids, DuelShape? shape = null)
    {
        if (OsuId(r["beatmapId"]) is not double map)
        {
            return null;
        }
        var recorded = r["scores"].Items.Where(s => IsOneOf(s["osuId"], ids)).ToList();
        if (shape != null)
        {
            recorded = ids.Select(u => recorded.FirstOrDefault(s => s["osuId"].Number == u)).Where(s => s != null).ToList();
        }
        var scores = JsNode.Array();
        foreach (var s in recorded)
        {
            var passed = s["passed"];
            scores.Add(JsNode.Object().Set("u", s["osuId"]).Set("score", DuelCount(s["score"]))
                .Set("acc", JsNode.NumOrNull(DuelRound(s["acc"], 2))).Set("combo", DuelCount(s["combo"]))
                .Set("miss", DuelCount(s["misses"])).Set("pass", !(passed.IsBool && !passed.BoolValue)));
        }
        var reason = DuelText(r["void"], 120);
        var round = JsNode.Object().Set("n", JsNode.NumOrNull(DuelInt(r["n"]))).Set("map", map)
            .Set("stars", JsNode.NumOrNull(DuelRound(r["stars"], 2))).Set("mods", DuelMods(r["mods"]))
            .Set("winner", reason == null && !(shape?.Size > 1) && IsOneOf(r["winner"], ids) ? r["winner"] : JsNode.NullValue)
            .Set("void", reason).Set("scores", scores);
        if (shape != null)
        {
            round.Set("won", reason == null ? TeamOrNull(r["winnerTeam"]) : JsNode.NullValue);
        }
        if (shape?.Tn != null)
        {
            round.Set("slot", DuelSlot(r["slot"])).Set("pick", TeamOrNull(r["pickedBy"]));
        }
        return round;
    }

    private static JsNode BestOf(JsNode v) => v.IsNumber && v.Number is 1 or 3 or 5 or 7 or 9 or 11 ? v : JsNode.NullValue;

    /// <summary>
    /// A finished, forfeited or abandoned duel as the site shows it (duels.mjs duelCopy), or null to leave it out.
    ///
    /// A team duel or a tournament match has, after a 1v1's keys: <c>size</c> (players a side), <c>teams</c>,
    /// <c>won</c> (the winning team, null when nobody won) and, for a tournament match, <c>tn</c>, <c>roll</c> and
    /// <c>bans</c>. Its players are { u, name, pts, team }, and <c>winner</c> is an osu! id only when it's a 1v1.
    /// </summary>
    internal static Duel DuelCopy(JsNode d, Func<double, bool> known)
    {
        var status = d["status"];
        if (OsuId(d["id"]) is not double id || !status.IsString || !DuelStatuses.Contains(status.Text))
        {
            return null;
        }
        if (DuelShapeOf(d) is not { } shape)
        {
            return null;
        }
        var team = shape.Size > 1 || shape.Tn != null;
        // A team duel is never ranked, whatever its record says.
        var ranked = d["ranked"].IsBool && d["ranked"].BoolValue && shape.Size == 1;
        var abandoned = status.Text == "abandoned";
        // An abandoned duel counts for nobody's rating, ranked or not.
        var (sides, players) = team ? DuelTeamSides(d["players"], shape.Size, known) : DuelSides(d["players"], known, ranked && !abandoned);
        var (teamPts, teams) = team ? DuelTeams(d["teams"]) : (null, null);
        if (sides == null || (team && teams == null))
        {
            return null;
        }
        var ids = sides.Select(s => s.U).ToArray();
        var min = DuelRound(d["stars"]["min"], 2);
        var max = DuelRound(d["stars"]["max"], 2);
        var winner = !abandoned && shape.Size == 1 && IsOneOf(d["winner"], ids) ? d["winner"] : JsNode.NullValue;
        var won = team && !abandoned ? TeamOrNull(d["winnerTeam"]) : JsNode.NullValue;
        var duel = new Duel
        {
            Id = id, Ranked = ranked, Status = status.Text, Start = TimeOf(d["startedAt"]), End = TimeOf(d["endedAt"]),
            Winner = winner.IsNumber ? winner.Number : null, Players = sides, Size = shape.Size, Won = won.IsNumber ? won.Number : null,
            TeamPts = teamPts, Tournament = shape.Tn?["id"].Number,
        };
        var rounds = JsNode.Array();
        foreach (var r in d["rounds"].Items)
        {
            if (DuelRoundCopy(r, ids, team ? shape : null) is { } round)
            {
                rounds.Add(round);
                duel.Maps.Add(round["map"].Number);
            }
        }
        duel.Node = JsNode.Object().Set("id", id).Set("code", DuelText(d["code"], 24)).Set("ranked", ranked).Set("bestOf", BestOf(d["bestOf"]))
            .Set("status", status.Text).Set("start", JsNode.NumOrNull(duel.Start)).Set("end", JsNode.NumOrNull(duel.End))
            .Set("mp", JsNode.NumOrNull(OsuId(d["matchId"])))
            .Set("stars", min != null && max != null ? JsNode.ArrayOf(JsNode.Num(min.Value), JsNode.Num(max.Value)) : JsNode.NullValue)
            .Set("wager", JsNode.NumOrNull(OsuId(d["wager"]))).Set("winner", winner).Set("players", players).Set("rounds", rounds);
        if (team)
        {
            duel.Node.Set("size", shape.Size).Set("teams", teams).Set("won", won);
        }
        if (shape.Tn != null)
        {
            duel.Node.Set("tn", shape.Tn).Set("roll", DuelRoll(d["roll"])).Set("bans", DuelBans(d["bans"], duel.Maps));
        }
        return duel;
    }

    /// <summary>
    /// A duel being played now (state.json <c>active</c>), from its allow-listed fields only, or null to leave it out. A
    /// team duel or a tournament match also has <c>size</c>, <c>teams</c>, each player's <c>team</c> and, for a tournament
    /// match, <c>tn</c>.
    /// </summary>
    internal static JsNode LiveCopy(JsNode d, Func<double, bool> known)
    {
        if (OsuId(d["id"]) is not double id || DuelShapeOf(d) is not { } shape)
        {
            return null;
        }
        if (shape.Size > 1 || shape.Tn != null)
        {
            var (sides, members) = DuelTeamSides(d["players"], shape.Size, known);
            var (_, teams) = DuelTeams(d["teams"]);
            if (sides == null || teams == null)
            {
                return null;
            }
            var live = LiveHead(d, id, shape.Size).Set("players", members).Set("size", shape.Size).Set("teams", teams);
            return shape.Tn != null ? live.Set("tn", shape.Tn) : live;
        }
        var list = d["players"];
        if (!list.IsArray || list.Count != 2)
        {
            return null;
        }
        var players = JsNode.Array(2);
        var ids = new double[2];
        for (var i = 0; i < 2; i++)
        {
            var p = list[i];
            if (OsuId(p["osuId"]) is not double u || !known(u))
            {
                return null;
            }
            ids[i] = u;
            players.Add(JsNode.Object().Set("u", u).Set("name", DuelName(p["name"], u)).Set("pts", DuelCount(p["points"])));
        }
        if (ids[0] == ids[1])
        {
            return null;
        }
        return LiveHead(d, id, shape.Size).Set("players", players);
    }

    /// <summary>What every live duel has before its players: { id, code, ranked, bestOf, start, mp }.</summary>
    private static JsNode LiveHead(JsNode d, double id, double size) =>
        JsNode.Object().Set("id", id).Set("code", DuelText(d["code"], 24)).Set("ranked", d["ranked"].IsBool && d["ranked"].BoolValue && size == 1)
            .Set("bestOf", BestOf(d["bestOf"])).Set("start", JsNode.NumOrNull(TimeOf(d["startedAt"]))).Set("mp", JsNode.NumOrNull(OsuId(d["matchId"])));

    private sealed class LadderRow
    {
        public double U, R, Rd, W, L, Streak, Peak;
        public bool Prov;
        public JsNode Name, Last;
        public JsNode Rank = JsNode.NullValue;
    }

    /// <summary>A ladder row from ratings.json, or null for a player the site doesn't show or who has no ranked duel yet.</summary>
    private static LadderRow DuelLadderRow(string key, JsNode r, Func<double, bool> known)
    {
        var u = JsNode.StringToNumber(key);
        if (!(JsMath.IsSafeInteger(u) && u > 0) || !known(u) || !r.Truthy || DuelRound(r["r"]) is not double rating)
        {
            return null;
        }
        var w = DuelCount(r["w"]);
        var l = DuelCount(r["l"]);
        if (w == 0 && l == 0)
        {
            return null;
        }
        var rd = DuelRound(r["rd"]) ?? 350;
        return new LadderRow
        {
            U = u, Name = JsNode.Str(DuelName(r["name"], u)), R = rating, Rd = rd, W = w, L = l, Streak = DuelInt(r["streak"]) ?? 0,
            Peak = Math.Max(DuelRound(r["peak"]) ?? 0, rating), Last = JsNode.NumOrNull(TimeOf(r["lastAt"])), Prov = rd >= Rules.DuelProvisionalRd,
        };
    }

    /// <summary><c>(b.end ?? b.start ?? 0) - (a.end ?? a.start ?? 0) || b.id - a.id</c>: newest first.</summary>
    private static int NewestFirst(Duel a, Duel b)
    {
        var c = JsSort.Sign((b.End ?? b.Start ?? 0) - (a.End ?? a.Start ?? 0));
        return c != 0 ? c : JsSort.Sign(b.Id - a.Id);
    }

    /// <summary><c>{ id: null }</c> for the duels' maps, ascending (build.mjs fills in the tuples).</summary>
    private static JsNode DuelMapsOf(IEnumerable<Duel> list)
    {
        var o = JsNode.Object();
        foreach (var id in list.SelectMany(d => d.Maps).Distinct().OrderBy(id => id))
        {
            o.Set(JsMath.ToString(id), JsNode.NullValue);
        }
        return o;
    }

    private sealed class DuelProfile
    {
        public JsNode Rating = JsNode.NullValue;
        public readonly JsNode Recent = JsNode.Array();
        public readonly List<double[]> H2h = new();
        public readonly Dictionary<double, double[]> H2hOf = new();
    }

    /// <summary>
    /// Everything the site shows of duels (duels.mjs duelsBlock), or a null file before the bot has a Duels folder.
    /// <paramref name="known"/> is whether a player is on the site (restricted players and players it doesn't track
    /// aren't).
    /// </summary>
    internal static DuelsResult DuelsBlock(DuelsData duels, Func<double, bool> known)
    {
        if (duels == null)
        {
            return new DuelsResult(null, JsNode.Object(), new Dictionary<double, JsNode>(), new List<double>(), new List<JsNode>(), JsNode.NullValue);
        }
        // The same duel twice (in two month files): the one read last, from the later month, wins.
        var byId = new Dictionary<double, Duel>();
        var order = new List<double>();
        foreach (var d in duels.Matches)
        {
            if (DuelCopy(d, known) is { } copy)
            {
                if (!byId.ContainsKey(copy.Id))
                {
                    order.Add(copy.Id);
                }
                byId[copy.Id] = copy;
            }
        }
        var all = order.Select(id => byId[id]).ToList();
        JsSort.Stable(all, NewestFirst);

        var rows = new List<LadderRow>();
        foreach (var (key, r) in JsNode.OrderedProps(duels.Ratings))
        {
            if (DuelLadderRow(key, r, known) is { } row)
            {
                rows.Add(row);
            }
        }
        int ByRating(LadderRow a, LadderRow b) => JsSort.Sign(b.R - a.R) is var c && c != 0 ? c : JsSort.Sign(a.U - b.U);
        var rated = rows.Where(r => !r.Prov).ToList();
        JsSort.Stable(rated, ByRating);
        var provisional = rows.Where(r => r.Prov).ToList();
        JsSort.Stable(provisional, ByRating);
        for (var i = 0; i < rated.Count; i++)
        {
            rated[i].Rank = JsNode.Num(i + 1);
        }
        var ladder = rated.Concat(provisional).ToList();
        var ladderNode = JsNode.Array(ladder.Count);
        foreach (var r in ladder)
        {
            ladderNode.Add(JsNode.Object().Set("u", r.U).Set("name", r.Name).Set("r", r.R).Set("rd", r.Rd).Set("w", r.W).Set("l", r.L)
                .Set("streak", r.Streak).Set("peak", r.Peak).Set("last", r.Last).Set("prov", r.Prov).Set("rank", r.Rank));
        }

        var live = new List<JsNode>();
        foreach (var d in duels.Active)
        {
            if (LiveCopy(d, known) is { } copy)
            {
                live.Add(copy);
            }
        }
        JsSort.Stable(live, (a, b) =>
        {
            var c = JsSort.Sign((b["start"].IsNullish ? 0 : b["start"].Number) - (a["start"].IsNullish ? 0 : a["start"].Number));
            return c != 0 ? c : JsSort.Sign(b["id"].Number - a["id"].Number);
        });

        var recent = all.Take(RecentDuels).ToList();
        var pages = JsNode.Object();
        var pageDuels = new Dictionary<string, List<Duel>>();
        foreach (var d in all)
        {
            var name = Rules.DuelFile(d.Id);
            var page = pages[name];
            if (page.IsUndefined)
            {
                pages.Set(name, page = JsNode.Object().Set("duels", JsNode.Object()).Set("maps", JsNode.Object()));
                pageDuels[name] = new List<Duel>();
            }
            page["duels"].Set(JsMath.ToString(d.Id), d.Node);
            pageDuels[name].Add(d);
        }
        foreach (var (name, page) in JsNode.OrderedProps(pages))
        {
            page.Set("maps", DuelMapsOf(pageDuels[name]));
        }

        // Each duelist's slice: their rating, their last duels and their record against each opponent (abandoned duels
        // show in the list but count for nobody).
        var profiles = new Dictionary<double, DuelProfile>();
        DuelProfile Profile(double u)
        {
            if (!profiles.TryGetValue(u, out var p))
            {
                profiles[u] = p = new DuelProfile();
            }
            return p;
        }
        foreach (var r in ladder)
        {
            Profile(r.U).Rating = JsNode.Object().Set("r", r.R).Set("rd", r.Rd).Set("prov", r.Prov).Set("rank", r.Rank).Set("w", r.W).Set("l", r.L)
                .Set("streak", r.Streak).Set("peak", r.Peak);
        }
        foreach (var d in all)
        {
            if (d.Size > 1)
            {
                // A team duel: on each of its players' lists, from their team's side, and in nobody's head-to-head.
                foreach (var me in d.Players)
                {
                    var p = Profile(me.U);
                    if (p.Recent.Count >= ProfileDuels)
                    {
                        continue;
                    }
                    var other = 1 - me.Team;
                    var opps = d.Players.Where(x => x.Team == other).Select(x => JsNode.Num(x.U)).ToList();
                    var o = JsNode.Object().Set("id", d.Id).Set("t", JsNode.NumOrNull(d.End ?? d.Start)).Set("opp", opps[0])
                        .Set("s", JsNode.ArrayOf(JsNode.Num(d.TeamPts[me.Team]), JsNode.Num(d.TeamPts[other])))
                        .Set("res", d.Won == me.Team ? "w" : d.Won == other ? "l" : "x").Set("ranked", d.Ranked);
                    if (d.Status == "forfeit")
                    {
                        o.Set("ff", 1);
                    }
                    o.Set("size", d.Size).Set("mates", ArrayOf(d.Players.Where(x => x.Team == me.Team && x.U != me.U).Select(x => JsNode.Num(x.U))))
                        .Set("opps", ArrayOf(opps));
                    if (d.Tournament is double tournament)
                    {
                        o.Set("tn", tournament);
                    }
                    p.Recent.Add(o);
                }
                continue;
            }
            foreach (var (me, them) in new[] { (d.Players[0], d.Players[1]), (d.Players[1], d.Players[0]) })
            {
                var p = Profile(me.U);
                var res = d.Winner == me.U ? "w" : d.Winner == them.U ? "l" : "x";
                if (p.Recent.Count < ProfileDuels)
                {
                    var o = JsNode.Object().Set("id", d.Id).Set("t", JsNode.NumOrNull(d.End ?? d.Start)).Set("opp", them.U)
                        .Set("s", JsNode.ArrayOf(JsNode.Num(me.Pts), JsNode.Num(them.Pts))).Set("res", res).Set("ranked", d.Ranked);
                    if (d.Status == "forfeit")
                    {
                        o.Set("ff", 1);
                    }
                    if (me.Rated)
                    {
                        o.Set("d", JsMath.Round(me.After - me.Before));
                    }
                    if (d.Tournament is double tournament)
                    {
                        o.Set("tn", tournament);
                    }
                    p.Recent.Add(o);
                }
                if (res == "x")
                {
                    continue;
                }
                if (!p.H2hOf.TryGetValue(them.U, out var h))
                {
                    p.H2hOf[them.U] = h = [them.U, 0, 0];
                    p.H2h.Add(h);
                }
                h[res == "w" ? 1 : 2]++;
            }
        }
        var slices = new Dictionary<double, JsNode>();
        foreach (var (u, p) in profiles)
        {
            JsSort.Stable(p.H2h, (a, b) =>
            {
                var c = JsSort.Sign(b[1] + b[2] - a[1] - a[2]);
                if (c != 0)
                {
                    return c;
                }
                c = JsSort.Sign(b[1] - a[1]);
                return c != 0 ? c : JsSort.Sign(a[0] - b[0]);
            });
            var h2h = JsNode.Array(p.H2h.Count);
            foreach (var h in p.H2h)
            {
                h2h.Add(JsNode.ArrayOf(JsNode.Num(h[0]), JsNode.Num(h[1]), JsNode.Num(h[2])));
            }
            slices[u] = JsNode.Object().Set("rating", p.Rating).Set("recent", p.Recent).Set("h2h", h2h);
        }

        var events = new List<JsNode>();
        // Ranked duels with a winner and an end time (both truthy, as in JavaScript), newest first.
        foreach (var d in all.Where(d => !(d.Size > 1) && d.Ranked && (d.Winner is > 0 or < 0) && (d.End is > 0 or < 0)).Take(FeedDuels))
        {
            var (won, lost) = d.Players[0].U == d.Winner ? (d.Players[0], d.Players[1]) : (d.Players[1], d.Players[0]);
            var e = JsNode.Object().Set("t", d.End.Value).Set("k", "duel").Set("u", won.U).Set("v", lost.U).Set("d", d.Id)
                .Set("sc", JsNode.ArrayOf(JsNode.Num(won.Pts), JsNode.Num(lost.Pts)));
            if (won.Rated)
            {
                e.Set("r", JsMath.Round(won.After - won.Before));
            }
            if (d.Status == "forfeit")
            {
                e.Set("ff", 1);
            }
            events.Add(e);
        }

        var mapIds = new List<double>();
        var seenMaps = new HashSet<double>();
        foreach (var id in all.SelectMany(d => d.Maps))
        {
            if (seenMaps.Add(id))
            {
                mapIds.Add(id);
            }
        }
        var file = JsNode.Object().Set("ladder", ladderNode).Set("live", ArrayOf(live)).Set("recent", ArrayOf(recent.Select(d => d.Node)))
            .Set("total", all.Count).Set("maps", DuelMapsOf(recent));
        var summary = JsNode.Object().Set("live", live.Count).Set("players", ladder.Count).Set("total", all.Count)
            .Set("leader", rated.Count > 0 ? JsNode.Num(rated[0].U) : JsNode.NullValue);
        return new DuelsResult(file, pages, slices, mapIds, events, summary);
    }

    /// <summary>
    /// The maps duels were played on and the ones their teams banned, from the bot's files as they are (duels.mjs
    /// duelMapIds): for the needed maps.
    /// </summary>
    internal static List<double> DuelMapIds(DuelsData duels)
    {
        var ids = new List<double>();
        if (duels == null)
        {
            return ids;
        }
        foreach (var d in duels.Matches)
        {
            foreach (var list in new[] { d["rounds"], d["bans"] })
            {
                foreach (var x in list.Items)
                {
                    if (OsuId(x["beatmapId"]) is double id)
                    {
                        ids.Add(id);
                    }
                }
            }
        }
        return ids;
    }
}
