using System.Collections.Generic;
using DoubleCube.Core;
using NUnit.Framework;

namespace DoubleCube.Tests
{
    public class OpponentSearchTests
    {
        [TestCase("", "3,5")]
        [TestCase(null, "3,5")]
        [TestCase("4,x", "3,5")]
        [TestCase("7,1,7", "1,7")]
        public void ReadsTheLengthsThatWereSaved(string saved, string expected)
        {
            Assert.AreEqual(expected, OpponentSearch.SaveLengths(OpponentSearch.ParseLengths(saved)));
        }

        [Test]
        public void AlwaysKeepsALength()
        {
            var lengths = new List<int> { 3, 5 };
            OpponentSearch.Toggle(lengths, 1);
            CollectionAssert.AreEqual(new[] { 1, 3, 5 }, lengths);
            OpponentSearch.Toggle(lengths, 5);
            OpponentSearch.Toggle(lengths, 1);
            OpponentSearch.Toggle(lengths, 3);
            CollectionAssert.AreEqual(new[] { 3 }, lengths);
        }

        [Test]
        public void SaysHowLongTheSearchHasTaken()
        {
            Assert.AreEqual("Looking for an opponent  \u00B7  0:07", OpponentSearch.Describe(7.9f));
            Assert.AreEqual("Looking for an opponent  \u00B7  1:05", OpponentSearch.Describe(65f));
        }
    }
}
