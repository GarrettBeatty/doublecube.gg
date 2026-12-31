using DoubleCube.Core;
using NUnit.Framework;

namespace DoubleCube.Tests
{
    public class InviteCodeTests
    {
        [TestCase("ABC234", "ABC234")]
        [TestCase(" abc-234 ", "ABC234")]
        [TestCase("https://doublecube.gg/j/ABC234", "ABC234")]
        [TestCase("https://doublecube.gg/j/abc234/?utm=x#top", "ABC234")]
        [TestCase("ABC23", null)]
        [TestCase("ABC2345", null)]
        [TestCase("ABCI01", null)]
        [TestCase("https://doublecube.gg/j/", null)]
        [TestCase("", null)]
        [TestCase(null, null)]
        public void Parse_AcceptsCodesAndLinks(string text, string expected)
        {
            Assert.AreEqual(expected, InviteCode.Parse(text));
        }

        [Test]
        public void FromLink_ReadsInvitePagesOnly()
        {
            Assert.AreEqual("ABC234", InviteCode.FromLink("https://doublecube.gg/?invite=ABC234"));
            Assert.IsNull(InviteCode.FromLink("https://doublecube.gg/"));
            Assert.IsNull(InviteCode.FromLink(""));
        }

        [Test]
        public void ToLink_CanBeReadBack()
        {
            string link = InviteCode.ToLink("https://doublecube.gg/", "ABC234");
            Assert.AreEqual("https://doublecube.gg/j/ABC234", link);
            Assert.AreEqual("ABC234", InviteCode.FromLink(link));
        }
    }
}
