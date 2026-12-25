using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using PtCatch.Engine.Js;
using PtCatch.Engine.Osu;
using Xunit;

namespace PtCatch.Engine.Tests;

/// <summary>The colours of avatars and covers: the same pixels give the numbers tools/lib/tones.test.mjs has.</summary>
public sealed class TonesTests
{
    private static int Tone(int w, int h, Func<int, (int R, int G, int B)> paint) => Tones.ToneOf(w, h, (x, _) =>
    {
        var (r, g, b) = paint(x);
        return ((byte)r, (byte)g, (byte)b, (byte)255);
    });

    [Fact]
    public void A_picture_has_the_hue_most_of_its_colour_has_and_a_grey_one_none()
    {
        Assert.Equal(6, Tone(150, 104, _ => (220, 40, 40)));
        Assert.Equal(54, Tone(64, 64, _ => (40, 90, 220)));
        Assert.Equal(0, Tone(10, 10, _ => (150, 130, 125)));
        Assert.Equal(0, Tone(64, 64, _ => (0, 0, 0)));
        Assert.Equal(54, Tone(90, 60, x => x < 30 ? (40, 90, 220) : x < 60 ? (255, 255, 255) : (0, 0, 0)));
    }

    [Fact]
    public void A_file_has_the_ids_as_steps_and_a_character_each()
    {
        Assert.Equal("{\"ids\":[4,5,11],\"tones\":\"0x1\"}", Tones.Pack(new Dictionary<int, int> { [9] = 72, [4] = 0, [20] = 1 }).Stringify());
    }

    [Fact]
    public async Task Offline_keeps_what_the_state_knows()
    {
        var state = JsNode.Parse("{\"players\":{\"7\":[\"a\",6]},\"sets\":{\"1\":6,\"2\":0}}");
        var kept = await Tones.Update([(7, "b", []), (8, "c", [])], [1, 5], state, null, null);
        Assert.Equal(new Dictionary<int, int> { [7] = 6 }, kept.Players);
        Assert.Equal(new Dictionary<int, int> { [1] = 6 }, kept.Sets);
        Assert.Equal(1, kept.Left);
        Assert.Equal(state.Stringify(), kept.State.Stringify());
    }
}
