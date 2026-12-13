using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using PtCatch.Engine.Export;
using PtCatch.Engine.Ingest;
using PtCatch.Engine.Js;
using Xunit;

namespace PtCatch.Engine.Tests;

/// <summary>
/// pools.json (Export/Build.Pools.cs, the port of tools/lib/pools.mjs): the cases, data and expected values of
/// pools.test.mjs. Its last case, the whole export with a pools.json in it, is Node's only: the engine's whole export is
/// checked against Node's by tools/engine-parity.mjs.
/// </summary>
public sealed class PoolsTests
{
    // ---- pools.test.mjs's fixtures --------------------------------------------------------------------------------

    /// <summary>JSON written with single quotes, for readability.</summary>
    private static string Q(string json) => json.Replace("'", "\"");

    private static JsNode J(string json) => JsNode.Parse(Q(json));

    /// <summary><c>{ ...o, ...extra }</c>, <paramref name="extra"/> as JSON.</summary>
    private static JsNode With(JsNode o, string extra)
    {
        if (extra != null)
        {
            foreach (var (key, value) in J(extra).Props)
            {
                o.Set(key, value);
            }
        }
        return o;
    }

    /// <summary>A beatmap as the bot's cache holds one. Maps 1 to 29 have a title; map 30 is cached without one.</summary>
    private static PoolMap MetaOf(double id) => id is >= 1 and <= 29
        ? new PoolMap(1000 + id, $"Artist {id}", $"Title {id}", $"Diff {id}", $"mapper{id}", 170 + id, 100 + id)
        : null;

    private static double PlayersOn(double id) => id == 1 ? 7 : id == 11 ? 2 : 0;

    private static JsNode Block(JsNode data, params double[] banned) => Build.PoolsBlock(data, MetaOf, banned, PlayersOn);

    private static JsNode Block(string data, params double[] banned) => Block(J(data), banned);

    private static JsNode Map(object osuId, string extra = null) => With(
        JsNode.Object().Set("osuId", osuId is string s ? JsNode.Str(s) : JsNode.Num(Convert.ToDouble(osuId)))
            .Set("setId", osuId is string ? JsNode.Str("500" + osuId) : JsNode.Num(500 + Convert.ToDouble(osuId)))
            .Set("sr", 5).Set("ruleset", 2).Set("tournaments", 1).Set("games", 4).Set("topMods", JsNode.Array()), extra);

    private static JsNode Entry(double osuId, string mods = "{'NM':2}", string extra = null)
    {
        var games = J(mods).Props.Sum(p => p.Value.IsNumber ? p.Value.Number : 0);
        return With(JsNode.Object().Set("osuId", osuId).Set("setId", 500 + osuId).Set("sr", 4.5).Set("games", games).Set("mods", J(mods)), extra);
    }

    private static JsNode Pool(string name, params JsNode[] maps) =>
        JsNode.Object().Set("name", name).Set("status", 4).Set("maps", JsNode.ArrayOf(maps));

    private static JsNode Obj(params (string Key, JsNode Value)[] props)
    {
        var o = JsNode.Object();
        foreach (var (key, value) in props)
        {
            o.Set(key, value);
        }
        return o;
    }

    private static JsNode[] Five => [Entry(1), Entry(2), Entry(3), Entry(4), Entry(5)];

    /// <summary><c>array.slice(from, to)</c>, as JSON.</summary>
    private static string Slice(JsNode array, int from, int to = int.MaxValue) =>
        Build.ArrayOf(array.Items.Skip(from).Take(to - from)).Stringify();

    /// <summary><c>list.map(x => [x[a], x[b], …])</c>, as JSON.</summary>
    private static string Cols(JsNode list, params int[] columns) =>
        Build.ArrayOf(list.Items.Select(x => JsNode.ArrayOf(columns.Select(c => x[c]).ToArray()))).Stringify();

    /// <summary><c>list.map(x => x[column])</c>, as JSON.</summary>
    private static string Col(JsNode list, int column) => Build.ArrayOf(list.Items.Select(x => x[column])).Stringify();

    private const string Empty = """{"stamp":0,"maps":[],"tournaments":[],"banned":[]}""";

    // ---- The cases of pools.test.mjs ------------------------------------------------------------------------------

    [Fact]
    public void Pools_json_the_stamp_a_tuple_per_map_the_tournaments_and_the_banned_list()
    {
        var data = Obj(
            ("refreshed", JsNode.Str("2026-11-01T04:11:00.3521265Z")),
            ("maps", J("[{'osuId':2,'setId':502,'sr':6.105,'ruleset':2,'tournaments':0,'games':3,'topMods':[{'mod':'DT','percentage':100}]}," +
                "{'osuId':1,'setId':501,'sr':5.444,'srHR':6.186,'srDT':7.5,'ruleset':2,'tournaments':3,'games':20," +
                "'topMods':[{'mod':'HR','percentage':94.6},{'mod':'NM','percentage':5.4}]}]")),
            ("convertPools", Obj(("84", Pool("Canada Catch Cup 3",
                Entry(11, "{'NM':3}"), Entry(12, "{'HD':3}"), Entry(13, "{'DT':8}"), Entry(14, "{'HR':1,'DT':1}"), Entry(15, "{'EZ':2,'NM':1}"))))));
        var file = Block(data, 456, 123);
        Assert.Equal(["stamp", "maps", "tournaments", "banned"], JsNode.OrderedProps(file).Select(p => p.Key));
        Assert.Equal((double)new DateTimeOffset(2026, 11, 1, 4, 11, 0, TimeSpan.Zero).ToUnixTimeSeconds(), file["stamp"].Number);
        // [id, set, artist, title, version, mapper, stars, starsHR, starsDT, bpm, length, tournaments, games, [nm, hd, hr, dt], convert, players]
        Assert.Equal(Q("[1,1001,'Artist 1','Title 1','Diff 1','mapper1',5.44,6.19,7.5,171,101,3,20,[5,0,95,0],0,7]"), file["maps"][0].Stringify());
        Assert.Equal(Q("[2,1002,'Artist 2','Title 2','Diff 2','mapper2',6.11,null,null,172,102,0,3,[0,0,0,100],0,0]"), file["maps"][1].Stringify());
        // A map only a pool names: one tournament, its games there, each mod's share of them; a convert, as convertPools' are.
        Assert.Equal(Q("[11,1011,'Artist 11','Title 11','Diff 11','mapper11',4.5,null,null,181,111,1,3,[100,0,0,0],1,2]"), file["maps"][2].Stringify());
        Assert.Equal("[1,2,11,12,13,14,15]", Col(file["maps"], 0));
        Assert.Equal(Q("[[84,'Canada Catch Cup 3',[[11,'NM'],[12,'HD'],[13,'DT'],[14,'HR'],[15,'FM']]]]"), file["tournaments"].Stringify());
        Assert.Equal("[123,456]", file["banned"].Stringify());
        Assert.Equal(
            Q("{'stamp':1793506260,'maps':[[1,1001,'Artist 1','Title 1','Diff 1','mapper1',5.44,6.19,7.5,171,101,3,20,[5,0,95,0],0,7]," +
              "[2,1002,'Artist 2','Title 2','Diff 2','mapper2',6.11,null,null,172,102,0,3,[0,0,0,100],0,0]," +
              "[11,1011,'Artist 11','Title 11','Diff 11','mapper11',4.5,null,null,181,111,1,3,[100,0,0,0],1,2]," +
              "[12,1012,'Artist 12','Title 12','Diff 12','mapper12',4.5,null,null,182,112,1,3,[0,100,0,0],1,0]," +
              "[13,1013,'Artist 13','Title 13','Diff 13','mapper13',4.5,null,null,183,113,1,8,[0,0,0,100],1,0]," +
              "[14,1014,'Artist 14','Title 14','Diff 14','mapper14',4.5,null,null,184,114,1,2,[0,0,50,50],1,0]," +
              "[15,1015,'Artist 15','Title 15','Diff 15','mapper15',4.5,null,null,185,115,1,3,[33,0,0,0],1,0]]," +
              "'tournaments':[[84,'Canada Catch Cup 3',[[11,'NM'],[12,'HD'],[13,'DT'],[14,'HR'],[15,'FM']]]],'banned':[123,456]}"),
            file.Stringify());
    }

    [Fact]
    public void No_tournament_maps_no_file_a_file_with_nothing_in_it_is_an_empty_one()
    {
        foreach (var data in new[] { null, JsNode.NullValue, JsNode.Undefined, JsNode.Array(), JsNode.Str("maps"), JsNode.Num(7) })
        {
            Assert.Null(Block(data));
        }
        Assert.Equal(Empty, Block("{}").Stringify());
        Assert.Equal(Empty, Block("{'refreshed':'soon','maps':'none','pools':[],'convertPools':4}").Stringify());
        foreach (var refreshed in new[] { "null", "1793506260", "''", "'not a date'" })
        {
            Assert.Equal(0, Block($"{{'refreshed':{refreshed}}}")["stamp"].Number);
        }
        Assert.Equal(1793506260, Block("{'refreshed':'2026-11-01T04:11:00'}")["stamp"].Number); // no zone: UTC, as everywhere in the bot's data
    }

    [Fact]
    public void Which_maps_the_ones_a_tournament_played_and_the_ones_a_pool_names_with_a_title_not_banned()
    {
        var data = Obj(
            ("maps", JsNode.ArrayOf(
                Map(1), Map(2, "{'tournaments':0,'games':0}"), Map(3, "{'tournaments':0,'games':2}"), Map(4, "{'tournaments':2,'games':0}"),
                Map(30), // no title in the cache
                Map(31), // not in the cache
                Map(5), // banned
                Map(1, "{'sr':9,'games':99}"), // listed twice: the first counts
                Map(0), Map(-6), Map(6.5), Map("7"), JsNode.NullValue, JsNode.Str("x"), J("{'sr':5,'tournaments':1}"),
                Map(8, "{'tournaments':-1,'games':1.5}"), Map(9, "{'tournaments':'2','games':null}"))),
            ("convertPools", Obj(("7", Pool("Seven", Entry(2), Entry(10), Entry(30), Entry(31), Entry(5), Entry(1, "{'DT':50}"))))));
        var file = Block(data, 5);
        // 2 is in though no tournament played it by the bot's count, as a pool names it; 10 only a pool names.
        Assert.Equal("[1,2,3,4,10]", Col(file["maps"], 0));
        Assert.Equal("[5,null,null,171,101,1,4,[0,0,0,0],0,7]", Slice(file["maps"][0], 6)); // the bot's own row, not the pool's
        Assert.Equal("[5]", file["banned"].Stringify());
        // Five of the pool's six maps made it... but two of those are 30 and 31 without a title and 5 is banned: three, so no tournament.
        Assert.Equal("[]", file["tournaments"].Stringify());
        // The metadata is the beatmap's: what's missing is '' or 0, and the set falls back to the bot's.
        var bare = Build.PoolsBlock(Obj(("maps", JsNode.ArrayOf(Map(40), Map(41)))),
            id => id == 40 ? new PoolMap(double.NaN, null, "T", null, null, 0, 0) : new PoolMap(0, null, "U", "", "", 0, 0));
        Assert.Equal(Q("[[40,540,'','T','','',5,null,null,0,0,1,4,[0,0,0,0],0,0],[41,541,'','U','','',5,null,null,0,0,1,4,[0,0,0,0],0,0]]"), bare["maps"].Stringify());
        PoolMap Titled(double id) => new(0, null, "T", null, null, 162.14, 95);
        Assert.Equal("[40,0]", Slice(Build.PoolsBlock(Obj(("maps", JsNode.ArrayOf(Map(40, "{'setId':null}")))), Titled)["maps"][0], 0, 2));
        Assert.Equal("[162.14,95]", Slice(Build.PoolsBlock(Obj(("maps", JsNode.ArrayOf(Map(40)))), Titled)["maps"][0], 9, 11));
    }

    [Fact]
    public void Star_ratings_to_two_places_and_Hard_Rocks_and_Double_Times_once_the_bot_has_them()
    {
        string Stars(JsNode map) => Slice(Block(Obj(("maps", JsNode.ArrayOf(map))))["maps"][0], 6, 9);
        Assert.Equal("[5.44,null,null]", Stars(Map(1, "{'sr':5.444}")));
        Assert.Equal("[5.45,6.19,8]", Stars(Map(1, "{'sr':5.445,'srHR':6.1851,'srDT':7.999}")));
        Assert.Equal("[1,null,0]", Stars(Map(1, "{'sr':1.005,'srHR':null,'srDT':0}")));
        Assert.Equal("[0,null,null]", Stars(Map(1, "{'sr':null,'srHR':'6.2'}").Set("srDT", double.NaN)));
        Assert.Equal("[0,null,null]", Stars(Map(1, "{'sr':'5.4'}")));
        // A map only a pool names has the pool's (the first that names it), or the bot's own row when it has one without plays.
        var data = Obj(
            ("maps", JsNode.ArrayOf(Map(2, "{'tournaments':0,'games':0,'sr':6.789,'srHR':7.891,'srDT':9.999}"))),
            ("pools", Obj(
                ("3", Pool("A", Entry(1, "{'NM':1}", "{'sr':4.321,'srHR':5.006,'srDT':6.5}"), Entry(2, "{'NM':1}", "{'sr':1}"))),
                ("4", Pool("B", Entry(1, "{'NM':1}", "{'sr':9}"))))));
        Assert.Equal("[[4.32,5.01,6.5],[6.79,7.89,10]]", Cols(Block(data)["maps"], 6, 7, 8));
    }

    [Fact]
    public void The_mods_a_map_was_played_with_the_bots_percentages_whole_for_a_map_only_pools_name_each_mods_share_of_its_games()
    {
        string Mods(string topMods) => Block(Obj(("maps", JsNode.ArrayOf(Map(1, topMods == null ? null : $"{{'topMods':{topMods}}}")))))["maps"][0][13].Stringify();
        Assert.Equal("[5,0,95,0]", Mods("[{'mod':'HR','percentage':94.6},{'mod':'NM','percentage':5.4}]"));
        Assert.Equal("[1,0,3,97]", Mods("[{'mod':'NM','percentage':0.5},{'mod':'HD','percentage':0.49},{'mod':'HR','percentage':2.5},{'mod':'DT','percentage':96.51}]"));
        Assert.Equal("[0,0,0,10]", Mods("[{'mod':'Other','percentage':60},{'mod':'EZ','percentage':30},{'mod':'DT','percentage':10}]"));
        Assert.Equal("[40,0,0,0]",
            Mods("[{'mod':'NM','percentage':40},{'mod':'NM','percentage':60},null,'HD',{'mod':'HD'},{'mod':'HR','percentage':'50'},{'mod':'DT','percentage':-5}]"));
        foreach (var topMods in new[] { "null", "[]", "'NM'", "{'NM':100}" })
        {
            Assert.Equal("[0,0,0,0]", Mods(topMods));
        }
        var none = Map(1);
        none.Remove("topMods");
        Assert.Equal("[0,0,0,0]", Block(Obj(("maps", JsNode.ArrayOf(none))))["maps"][0][13].Stringify());

        // Only pools name these: the games are counted over every pool that names the map.
        var data = Obj(("pools", Obj(
            ("3", Pool("A", Entry(1, "{'NM':1,'HD':2}"), Entry(2, "{'HR':1,'DT':1,'EZ':1}"), Entry(3, "{}"), Entry(4, "{'NM':3}", "{'games':7}"))),
            ("4", Pool("B", Entry(1, "{'HD':1,'Other':4}"), Entry(3, "{'FL':0}"), Entry(4, "{'NM':-2,'HD':1.5,'DT':'3','HR':2}", "{'games':null}"))))));
        Assert.Equal(
            "[[1,2,8,[13,38,0,0]]," + // 1 of 8, 3 of 8, and 4 with other mods
            "[2,1,3,[0,0,33,33]]," +
            "[3,2,0,[0,0,0,0]]," + // named, never played
            "[4,2,7,[60,0,40,0]]]", // `games` is the entry's; the shares are of the games its mods add up to
            Cols(Block(data)["maps"], 0, 11, 12, 13));
    }

    [Fact]
    public void A_convert_is_an_osu_standard_map_by_the_bots_ruleset_and_anything_only_convertPools_names()
    {
        string ConvertOf(JsNode file) => Cols(file["maps"], 0, 14);
        var unsaid = Map(4);
        unsaid.Remove("ruleset");
        Assert.Equal("[[1,1],[2,0],[3,0],[4,0],[5,0]]",
            ConvertOf(Block(Obj(("maps", JsNode.ArrayOf(Map(1, "{'ruleset':0}"), Map(2, "{'ruleset':2}"), Map(3, "{'ruleset':1}"), unsaid, Map(5, "{'ruleset':'0'}")))))));
        // convertPools names converts only.
        Assert.Equal("[[1,1],[2,0]]", ConvertOf(Block(Obj(("convertPools", Obj(("7", Pool("C", Entry(1), Entry(2, "{'NM':1}", "{'ruleset':2}")))))))));
        // `pools` says which each map is; an entry that doesn't is a catch map.
        JsNode Pools() => Obj(("7", Pool("P", Entry(1, "{'NM':1}", "{'ruleset':0}"), Entry(2, "{'NM':1}", "{'ruleset':2}"), Entry(3), Entry(4, "{'NM':1}", "{'ruleset':0}"))));
        Assert.Equal("[[1,1],[2,0],[3,0],[4,1]]", ConvertOf(Block(Obj(("pools", Pools())))));
        // The bot's own row for the map says first, also when it has it without plays.
        Assert.Equal("[[1,0],[2,0],[3,1],[4,0]]", ConvertOf(Block(Obj(("pools", Pools()), ("maps", JsNode.ArrayOf(
            Map(1, "{'ruleset':2}"), Map(4, "{'ruleset':2,'tournaments':0,'games':0}"), Map(3, "{'ruleset':0,'tournaments':0,'games':0}")))))));
    }

    [Fact]
    public void Tournaments_from_pools_when_the_bot_writes_it_else_convertPools_each_maps_mod_by_name()
    {
        string Ids(JsNode file) => Col(file["tournaments"], 0);
        // `pools` wins once it has a tournament; an empty one, or one that isn't an object, doesn't.
        Assert.Equal("[3]", Ids(Block(Obj(("pools", Obj(("3", Pool("Full", Five)))), ("convertPools", Obj(("4", Pool("Converts", Five))))))));
        foreach (var pools in new[] { JsNode.Undefined, JsNode.NullValue, JsNode.Object(), JsNode.Array(), JsNode.Str("x") })
        {
            Assert.Equal("[4]", Ids(Block(Obj(("pools", pools), ("convertPools", Obj(("4", Pool("Converts", Five))))))));
        }

        // The mod most of the entry's games were played with; NM, HD, HR, DT in that order when tied; any other mod is FM.
        string Mod(JsNode mods) =>
            Block(Obj(("pools", Obj(("3", Pool("T", [Entry(1).Set("mods", mods), .. Five.Skip(1)]))))))["tournaments"][0][2][0][1].Text;
        Assert.Equal("NM", Mod(J("{'NM':3}")));
        Assert.Equal("HD", Mod(J("{'NM':1,'HD':2,'HR':2,'DT':2}")));
        Assert.Equal("HR", Mod(J("{'HR':2,'DT':2}")));
        Assert.Equal("DT", Mod(J("{'DT':2,'FL':2}")));
        Assert.Equal("FM", Mod(J("{'EZ':1,'HT':1,'Other':1,'DT':2}")));
        Assert.Equal("FM", Mod(J("{'FM':4,'NM':3}")));
        Assert.Equal("FM", Mod(J("{'DTEZ':1}")));
        Assert.Equal("NM", Mod(J("{}")));
        foreach (var mods in new[] { JsNode.Undefined, JsNode.NullValue, JsNode.Str("NM"), J("['HD']"), J("{'HD':'3'}"), J("{'HD':-1}"), J("{'HD':1.5}") })
        {
            Assert.Equal("NM", Mod(mods));
        }

        // Only maps that are in `maps`, in the bot's order, a map once; fewer than MinPool of them and the tournament is left out.
        Assert.Equal(5, Build.MinPool);
        var four = Five.Take(4).ToArray();
        var data = Obj(("pools", Obj(
            ("20", Pool("  Zeta Cup  ", Entry(9, "{'DT':1}"), Entry(30), Entry(8, "{'HD':1}"), Entry(31), Entry(7), Entry(9, "{'HR':5}"), Entry(6), JsNode.NullValue, Entry(0),
                J("{'mods':{'NM':1}}"), Entry(5, "{'HR':1}"), Entry(4))),
            ("3", Pool("alpha open", Five)),
            ("100", Pool("Alpha Open", Five)),
            ("7", Pool("Beta", four)), // four maps
            ("8", Pool("Gamma", [.. four, Entry(30)])), // five maps, one without a title
            ("9", Pool("Delta", [.. four, Entry(6)])), // five, one banned
            ("11", Pool(null, Five)),
            ("12", Pool($" {new string('n', 90)} ", Five)),
            ("13", Pool("Beta", Five)),
            ("5", Pool("Beta", Five)),
            ("14", JsNode.Str("not a pool")), ("15", JsNode.NullValue), ("16", JsNode.Array()), ("17", Pool("No maps").Set("maps", "x")), ("18", J("{'name':'No maps either'}")),
            ("0", Pool("Zero", Five)), ("-4", Pool("Minus", Five)), ("x", Pool("Letters", Five)), ("2.5", Pool("Half", Five)))));
        var file = Block(data, 6);
        // By name as the players are (localeCompare: a sign first, then letters whatever their case), then by id.
        Assert.Equal(Q($"[[11,'#11'],[3,'alpha open'],[100,'Alpha Open'],[5,'Beta'],[13,'Beta'],[12,'{new string('n', 80)}'],[20,'Zeta Cup']]"), Cols(file["tournaments"], 0, 1));
        Assert.Equal(Q("[[9,'DT'],[8,'HD'],[7,'NM'],[5,'HR'],[4,'NM']]"), file["tournaments"][6][2].Stringify());
        Assert.Equal(Q("[[1,'NM'],[2,'NM'],[3,'NM'],[4,'NM'],[5,'NM']]"), file["tournaments"][1][2].Stringify());
    }

    [Fact]
    public void The_banned_list_every_id_of_the_bots_ascending_none_without_one()
    {
        Assert.Equal("[4,17,30,2000000]", Block("{}", 30, 4, 2000000, 17)["banned"].Stringify());
        // The reader keeps the file's numbers (BotDataReader.Load); what isn't a beatmap id among them is left out here.
        Assert.Equal("[4,5]", Block("{}", 5, 0, -3, 2.5, 4, 5)["banned"].Stringify());
        Assert.Equal("[]", Build.PoolsBlock(J("{}"), MetaOf)["banned"].Stringify());
        // A banned map is in no list of maps, whoever names it.
        var file = Block(Obj(("maps", JsNode.ArrayOf(Map(1), Map(2))), ("pools", Obj(("3", Pool("T", [.. Five, Entry(6)]))))), 1, 6);
        Assert.Equal("[2,3,4,5]", Col(file["maps"], 0));
        Assert.Equal("[]", file["tournaments"].Stringify());
        Assert.Equal("[1,6]", file["banned"].Stringify());
    }

    [Fact]
    public void LoadTournamentMaps_the_bots_file_as_it_is_null_without_one_or_when_it_isnt_an_object()
    {
        var dir = Directory.CreateTempSubdirectory("pools-").FullName;
        try
        {
            Assert.Null(BotDataReader.LoadTournamentMaps(dir, null));
            Directory.CreateDirectory(Path.Combine(dir, "Hill"));
            Assert.Null(BotDataReader.LoadTournamentMaps(dir, null)); // a Hill folder without the file
            var file = Path.Combine(dir, "Hill", "tournament-maps.json");
            // The bot writes a byte order mark.
            File.WriteAllText(file, "﻿" + Q("{'refreshed':'2026-11-01T04:11:00Z','maps':[{'osuId':1}],'convertPools':{}}"), new System.Text.UTF8Encoding(false));
            Assert.Equal(Q("{'refreshed':'2026-11-01T04:11:00Z','maps':[{'osuId':1}],'convertPools':{}}"), BotDataReader.LoadTournamentMaps(dir, null).Stringify());
            var warnings = new List<string>();
            foreach (var text in new[] { "{\"maps\":", "", "[]", "null", "7", "\"maps\"" })
            {
                File.WriteAllText(file, text, new System.Text.UTF8Encoding(false));
                Assert.Null(BotDataReader.LoadTournamentMaps(dir, warnings.Add));
            }
            Assert.Equal(2, warnings.Count); // the two that won't parse
            Assert.All(warnings, w => Assert.StartsWith("  skipped Hill/tournament-maps.json: ", w));
        }
        finally
        {
            Directory.Delete(dir, true);
        }
    }
}
