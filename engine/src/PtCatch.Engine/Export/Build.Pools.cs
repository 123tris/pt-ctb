using System;
using System.Collections.Generic;
using System.Linq;
using PtCatch.Engine.Js;
using PtCatch.Engine.World;

namespace PtCatch.Engine.Export;

/// <summary>
/// What pools.json takes from a beatmap (pools.mjs reads the same off the cached map): its set (0 when the cache has
/// none), artist, title, difficulty name and mapper, its bpm and its length in seconds.
/// </summary>
internal sealed record PoolMap(double Set, string Artist, string Title, string Version, string Creator, double Bpm, double Length);

public sealed partial class Build
{
    /// <summary>A tournament is listed when this many of its maps are in the file.</summary>
    internal const int MinPool = 5;

    /// <summary>The mods a map's games are counted under, in the order ties go; a game with any other mod is free mod's.</summary>
    private static readonly string[] PoolMods = ["NM", "HD", "HR", "DT"];
    private const string FreeMod = "FM";

    private JsNode poolsFile;

    /// <summary>
    /// pools.json (tools/lib/pools.mjs poolsBlock), for the tournament organisers' pool builder: the maps osu!catch
    /// tournaments played and the tournaments' own pools, from the bot's Hill/tournament-maps.json. Nothing until the bot
    /// keeps one. A map is in it when its title is known: from the maps loaded for the rest of the export, or from the
    /// exporter's own cache of osu!'s. Pool maps aren't asked for on their own, so the export fetches nothing for them.
    /// </summary>
    private void BuildPools()
    {
        if (bot.TournamentMaps == null)
        {
            return;
        }
        poolsFile = PoolsBlock(bot.TournamentMaps, PoolMapOf, bot.BannedIds,
            id => id <= int.MaxValue && boardOf.TryGetValue((int)id, out var board) ? board.Entries.Count : 0);
    }

    /// <summary>A map's titled row: the export's own, else the osu! cache's; null when neither has a title.</summary>
    private PoolMap PoolMapOf(double id)
    {
        if (id > int.MaxValue)
        {
            return null; // past int's range: on no cached map
        }
        foreach (var table in new[] { maps, extraTitles })
        {
            var row = table?.RowOf((int)id) ?? -1;
            if (table != null && table.HasTitle(row))
            {
                return new PoolMap(table.SetId[row], table.Artist[row], table.Title[row], table.Version[row], table.Creator[row],
                    table.Bpm[row], table.HitLength[row]);
            }
        }
        return null;
    }

    /// <summary><c>percent(v)</c>: a share of a map's games, as a whole percentage.</summary>
    private static double PoolPercent(JsNode v) => v.IsNumber && double.IsFinite(v.Number) && v.Number > 0 ? JsMath.Round(v.Number) : 0;

    /// <summary><c>rulesetOf(e)</c>: the map's own ruleset (0 osu!standard, 2 catch) when the entry says, else null.</summary>
    private static double? PoolRuleset(JsNode e) => e != null && e["ruleset"].IsSafeInteger ? e["ruleset"].Number : null;

    private static bool PoolPlayed(JsNode m) => DuelCount(m["tournaments"]) > 0 || DuelCount(m["games"]) > 0;

    /// <summary><c>modGames(mods)</c>: a pool entry's games by mod, [NM, HD, HR, DT, every other mod].</summary>
    private static double[] PoolModGames(JsNode mods)
    {
        var games = new double[PoolMods.Length + 1];
        if (mods.IsObject)
        {
            foreach (var (mod, n) in mods.Props)
            {
                var i = Array.IndexOf(PoolMods, mod);
                games[i >= 0 ? i : PoolMods.Length] += DuelCount(n);
            }
        }
        return games;
    }

    /// <summary><c>topMod(games)</c>: the mod most of an entry's games were played with, the first of them when tied.</summary>
    private static string PoolTopMod(double[] games)
    {
        var top = 0;
        for (var i = 1; i < games.Length; i++)
        {
            if (games[i] > games[top])
            {
                top = i;
            }
        }
        return top < PoolMods.Length ? PoolMods[top] : FreeMod;
    }

    /// <summary>What the pools say about a map: the first entry that names it, and the counts over all of them.</summary>
    private sealed class PoolNamed
    {
        public JsNode First;
        public double Tournaments, Games;
        public readonly double[] Mods = new double[PoolMods.Length + 1];
    }

    /// <summary>
    /// pools.json (pools.mjs poolsBlock), or null when the bot has no tournament maps (then there's no file):
    /// { stamp, maps: [[id, set, artist, title, version, mapper, stars, starsHR, starsDT, bpm, length, tournaments, games,
    /// [nm, hd, hr, dt], convert, players]], tournaments: [[id, name, [[map, mod]]]], banned: [id] }.
    /// <paramref name="metaOf"/> gives a map's titled beatmap or null, <paramref name="banned"/> is the bot's banned list
    /// as it is, and <paramref name="playersOn"/> how many players here have a score on a map.
    /// </summary>
    internal static JsNode PoolsBlock(JsNode data, Func<double, PoolMap> metaOf, IEnumerable<double> banned = null, Func<double, double> playersOn = null)
    {
        if (data == null || !data.IsObject)
        {
            return null;
        }
        var bannedIds = new HashSet<double>(banned ?? []);

        // The bot's own row per map (the first, if it lists one twice).
        var listed = new Dictionary<double, JsNode>();
        var listedOrder = new List<double>();
        foreach (var m in data["maps"].Items)
        {
            if (OsuId(m["osuId"]) is double id && listed.TryAdd(id, m))
            {
                listedOrder.Add(id);
            }
        }

        // The tournaments' pools: `pools` once the bot writes one, the converts' pools until then.
        var full = data["pools"].IsObject && data["pools"].Count > 0;
        var source = full ? data["pools"] : data["convertPools"];
        var pools = new List<(double Id, string Name, List<(double Map, string Mod)> Entries)>();
        var named = new Dictionary<double, PoolNamed>();
        var namedOrder = new List<double>();
        var taken = new HashSet<double>();
        foreach (var (key, t) in JsNode.OrderedProps(source))
        {
            var id = JsNode.StringToNumber(key);
            if (!(JsMath.IsSafeInteger(id) && id > 0) || taken.Contains(id) || !t.IsObject)
            {
                continue;
            }
            taken.Add(id);
            var entries = new List<(double Map, string Mod)>();
            var seen = new HashSet<double>();
            foreach (var e in t["maps"].Items)
            {
                if (OsuId(e["osuId"]) is not double map || !seen.Add(map))
                {
                    continue;
                }
                var games = PoolModGames(e["mods"]);
                entries.Add((map, PoolTopMod(games)));
                if (!named.TryGetValue(map, out var all))
                {
                    named[map] = all = new PoolNamed { First = e };
                    namedOrder.Add(map);
                }
                all.Tournaments++;
                all.Games += DuelCount(e["games"]);
                for (var i = 0; i < games.Length; i++)
                {
                    all.Mods[i] += games[i];
                }
            }
            pools.Add((id, DuelText(t["name"]) ?? "#" + JsMath.ToString(id), entries));
        }

        var rows = new Dictionary<double, JsNode>();
        void Add(double id, JsNode entry, double tournaments, double games, JsNode mods, int convert)
        {
            var raw = bannedIds.Contains(id) ? null : metaOf(id);
            if (raw == null)
            {
                return;
            }
            var set = raw.Set != 0 && !double.IsNaN(raw.Set) ? raw.Set : OsuId(entry["setId"]) ?? 0;
            rows[id] = JsNode.ArrayOf(
                JsNode.Num(id), JsNode.Num(set), JsNode.Str(OrEmpty(raw.Artist)), JsNode.Str(OrEmpty(raw.Title)), JsNode.Str(OrEmpty(raw.Version)),
                JsNode.Str(OrEmpty(raw.Creator)), JsNode.Num(DuelRound(entry["sr"], 2) ?? 0), JsNode.NumOrNull(DuelRound(entry["srHR"], 2)),
                JsNode.NumOrNull(DuelRound(entry["srDT"], 2)), JsNode.Num(raw.Bpm), JsNode.Num(raw.Length),
                JsNode.Num(tournaments), JsNode.Num(games), mods, JsNode.Num(convert), JsNode.Num(playersOn?.Invoke(id) ?? 0));
        }
        foreach (var id in listedOrder)
        {
            var m = listed[id];
            if (!PoolPlayed(m))
            {
                continue;
            }
            var top = m["topMods"].Items;
            var mods = JsNode.Array(PoolMods.Length);
            foreach (var mod in PoolMods)
            {
                var found = top.FirstOrDefault(x => x["mod"].IsString && x["mod"].Text == mod);
                mods.Add(found == null ? 0 : PoolPercent(found["percentage"]));
            }
            Add(id, m, DuelCount(m["tournaments"]), DuelCount(m["games"]), mods, PoolRuleset(m) == 0 ? 1 : 0);
        }
        foreach (var id in namedOrder)
        {
            // A map the bot lists without a tournament or a game keeps its star ratings from there.
            var all = named[id];
            listed.TryGetValue(id, out var own);
            if (own != null && PoolPlayed(own))
            {
                continue;
            }
            double total = 0;
            foreach (var n in all.Mods)
            {
                total += n;
            }
            var ruleset = PoolRuleset(own) ?? PoolRuleset(all.First) ?? (full ? 2 : 0);
            var mods = JsNode.Array(PoolMods.Length);
            for (var i = 0; i < PoolMods.Length; i++)
            {
                mods.Add(total != 0 ? JsMath.Round(all.Mods[i] * 100 / total) : 0);
            }
            Add(id, own ?? all.First, all.Tournaments, all.Games, mods, ruleset == 0 ? 1 : 0);
        }

        var tournaments = new List<(double Id, string Name, JsNode Node)>();
        foreach (var (id, name, entries) in pools)
        {
            var kept = entries.Where(e => rows.ContainsKey(e.Map)).Select(e => JsNode.ArrayOf(JsNode.Num(e.Map), JsNode.Str(e.Mod))).ToList();
            if (kept.Count >= MinPool)
            {
                tournaments.Add((id, name, JsNode.ArrayOf(JsNode.Num(id), JsNode.Str(name), ArrayOf(kept))));
            }
        }
        JsSort.Stable(tournaments, (a, b) => JsSort.LocaleCompare(a.Name, b.Name) is var c && c != 0 ? c : JsSort.Sign(a.Id - b.Id));

        var bannedList = JsNode.Array();
        foreach (var id in bannedIds.Where(id => JsMath.IsSafeInteger(id) && id > 0).OrderBy(id => id))
        {
            bannedList.Add(id);
        }
        return JsNode.Object()
            .Set("stamp", TimeOf(data["refreshed"]) ?? 0)
            .Set("maps", ArrayOf(rows.OrderBy(row => row.Key).Select(row => row.Value)))
            .Set("tournaments", ArrayOf(tournaments.Select(t => t.Node)))
            .Set("banned", bannedList);
    }
}
