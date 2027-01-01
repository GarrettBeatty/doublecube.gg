using DoubleCube.Core;
using NUnit.Framework;

namespace DoubleCube.Tests
{
    public class FontCoverageTests
    {
        [TestCase(null, true)]
        [TestCase("", true)]
        [TestCase("Ann rolled 6-5", true)]
        [TestCase("Zoë Łukasz Şık", true)]
        [TestCase("Žſ", true)]
        [TestCase("Cube 2×  ·  1 point", true)]
        [TestCase("Zoe\u0308", false)]
        [TestCase("Дмитрий", false)]
        [TestCase("Γιώργος", false)]
        [TestCase("דוד is playing Ann", false)]
        [TestCase("محمد", false)]
        [TestCase("王小明", false)]
        [TestCase("김민준", false)]
        [TestCase("Ann 🎲", false)]
        public void CanShow_FindsWhatTheFontLacks(string text, bool expected)
        {
            Assert.AreEqual(expected, FontCoverage.CanShow(text));
        }
    }
}
