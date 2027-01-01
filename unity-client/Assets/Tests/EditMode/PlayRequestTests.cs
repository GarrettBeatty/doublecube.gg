using DoubleCube.Core;
using DoubleCube.Engine;
using NUnit.Framework;

namespace DoubleCube.Tests
{
    public class PlayRequestTests
    {
        [TestCase("https://doublecube.gg/play", WebMode.Any)]
        [TestCase("https://doublecube.gg/play?mode=local", WebMode.Local)]
        [TestCase("https://doublecube.gg/play?mode=resume", WebMode.Resume)]
        [TestCase("https://doublecube.gg/play?utm_source=x&mode=puzzle#top", WebMode.Puzzle)]
        [TestCase("https://doublecube.gg/play?mode=nonsense", WebMode.Any)]
        [TestCase("https://doublecube.gg/play?mode=3", WebMode.Any)]
        [TestCase("https://doublecube.gg/play?mode=", WebMode.Any)]
        [TestCase("https://doublecube.gg/play?invite=ABC234", WebMode.Any)]
        [TestCase("", WebMode.Any)]
        [TestCase(null, WebMode.Any)]
        public void FromUrl_ReadsTheMode(string url, WebMode expected)
        {
            Assert.AreEqual(expected, PlayRequest.FromUrl(url).Mode);
        }

        [Test]
        public void FromUrl_ReadsTheChoices()
        {
            PlayRequest request = PlayRequest.FromUrl("https://doublecube.gg/play?mode=computer&opponent=Odette&length=5");
            Assert.AreEqual(WebMode.Computer, request.Mode);
            Assert.AreEqual("odette", request.Opponent);
            Assert.AreEqual(5, request.Length);
            Assert.AreEqual("cube", PlayRequest.FromUrl("/play?mode=learn&lesson=cube").Lesson);
        }

        [TestCase("4")]
        [TestCase("-1")]
        [TestCase("many")]
        public void FromUrl_LeavesOutLengthsThatDontExist(string length)
        {
            Assert.IsNull(PlayRequest.FromUrl("/play?mode=local&length=" + length).Length);
        }

        [Test]
        public void EveryOpponentCanBeNamedInAnAddress()
        {
            for (int i = 0; i < Opponent.All.Length; i++) Assert.AreEqual(i, Opponent.IndexOfSlug(Opponent.All[i].Slug));
            Assert.AreEqual("professor", Opponent.Professor.Slug);
            Assert.AreEqual(-1, Opponent.IndexOfSlug("nobody"));
            Assert.AreEqual(-1, Opponent.IndexOfSlug(null));
        }
    }
}
