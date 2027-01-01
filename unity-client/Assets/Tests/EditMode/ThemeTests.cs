using System.Linq;
using DoubleCube.Core;
using NUnit.Framework;
using UnityEngine;

namespace DoubleCube.Tests
{
    public class ThemeTests
    {
        [TearDown]
        public void RestoreTheme()
        {
            Palette.Use(Themes.Default);
        }

        [Test]
        public void Walnut_KeepsItsOriginalShades()
        {
            Palette.Use(Themes.Walnut);
            Assert.AreEqual("#15301F", ColorMath.ToHex(Palette.PanelCard));
            Assert.AreEqual("#12261C", ColorMath.ToHex(Palette.PanelBg));
            Assert.AreEqual("#0B110E", ColorMath.ToHex(Palette.ScrimDark));
            Assert.AreEqual("#3A2214", ColorMath.ToHex(Palette.ButtonDark));
            Assert.AreEqual("#5D3820", ColorMath.ToHex(Palette.ButtonMid));
            Assert.AreEqual("#825334", ColorMath.ToHex(Palette.ButtonLight));
            Assert.AreEqual("#1F5A3E", ColorMath.ToHex(Palette.ButtonGo));
            Assert.AreEqual("#D4A543", ColorMath.ToHex(Palette.Accent));
            Assert.AreEqual("#F0CA72", ColorMath.ToHex(Palette.AccentBright));
            Assert.AreEqual("#C2B7A6", ColorMath.ToHex(Palette.FrameText));
            Assert.AreEqual(0.92f, Palette.PanelBg.Value.a, 0.001f);
        }

        [Test]
        public void EveryTheme_HasReadableMenus()
        {
            Theme extreme = Themes.Walnut.Named("own-1", "Extreme");
            var themes = Themes.BuiltIn.ToList();
            foreach (Color color in new[] { Color.white, Color.black, Color.yellow, Color.blue, Color.gray })
            {
                Theme theme = extreme;
                for (int i = 0; i < Theme.SlotCount; i++) theme = theme.With((ThemeSlot)i, color);
                themes.Add(theme);
            }

            foreach (Theme theme in themes)
            {
                Palette.Use(theme);
                foreach (PaletteColor background in new[] { Palette.PanelCard, Palette.PanelBg, Palette.ButtonDark, Palette.ButtonMid, Palette.ButtonLight, Palette.ButtonGo })
                    Assert.GreaterOrEqual(ColorMath.Contrast(background, Palette.TextCream), 4.9f, theme.Name);
                Assert.GreaterOrEqual(ColorMath.Contrast(Palette.Accent, Palette.PanelCard), 4.9f, theme.Name);
                Assert.GreaterOrEqual(ColorMath.Contrast(Palette.FrameText, theme[ThemeSlot.Frame]), 2.9f, theme.Name);
            }
        }

        [Test]
        public void BuiltInThemes_AreDistinctAndPlayable()
        {
            CollectionAssert.AllItemsAreUnique(Themes.BuiltIn.Select(theme => theme.Id));
            CollectionAssert.AllItemsAreUnique(Themes.BuiltIn.Select(theme => theme.Name));
            foreach (Theme theme in Themes.BuiltIn)
            {
                Assert.IsNull(theme.FindProblem(), theme.Name);
                Assert.LessOrEqual(theme.Name.Length, Theme.MaxNameLength);
            }
        }

        [Test]
        public void PaletteColors_FollowTheTheme()
        {
            PaletteColor faded = Palette.PointLight.WithAlpha(0.5f);
            Palette.Use(Themes.Walnut.With(ThemeSlot.LightPoints, Color.blue));
            Assert.AreEqual("#0000FF", ColorMath.ToHex(faded));
            Assert.AreEqual(0.5f, faded.Value.a, 0.001f);
        }

        [Test]
        public void FindProblem_WarnsAboutCheckers()
        {
            Assert.IsNotNull(Themes.Walnut.With(ThemeSlot.DarkCheckers, Themes.Walnut[ThemeSlot.LightCheckers]).FindProblem());
            Theme swapped = Themes.Walnut.With(ThemeSlot.DarkCheckers, Color.white).With(ThemeSlot.LightCheckers, Color.black);
            StringAssert.Contains("darker", swapped.FindProblem());
        }

        [Test]
        public void Collection_SurvivesSaving()
        {
            var themes = new ThemeCollection();
            Theme mine = themes.CreateCopy(Themes.FindBuiltIn("ocean")).With(ThemeSlot.Accent, ColorMath.Hex("#123456"));
            themes.Save(mine.Named(mine.Id, "Beach \"house\""));

            ThemeCollection loaded = ThemeCollection.FromJson(themes.ToJson());
            Assert.AreEqual(1, loaded.Own.Count);
            Assert.AreEqual(mine.Id, loaded.Current.Id);
            Assert.AreEqual("Beach \"house\"", loaded.Current.Name);
            Assert.AreEqual("#123456", ColorMath.ToHex(loaded.Current[ThemeSlot.Accent]));
            Assert.AreEqual(ColorMath.ToHex(mine[ThemeSlot.Board]), ColorMath.ToHex(loaded.Current[ThemeSlot.Board]));
        }

        [Test]
        public void Collection_SavingAgainReplaces_AndDeletingFallsBack()
        {
            var themes = new ThemeCollection();
            Theme mine = themes.CreateCopy(Themes.Walnut);
            themes.Save(mine);
            themes.Save(mine.With(ThemeSlot.Board, Color.red));
            Assert.AreEqual(1, themes.Own.Count);
            Assert.AreEqual(Color.red, themes.Current[ThemeSlot.Board]);

            themes.Delete(themes.Current);
            Assert.AreEqual(0, themes.Own.Count);
            Assert.AreSame(Themes.Default, themes.Current);
        }

        [Test]
        public void Collection_HasALimit_AndReusesFreedIds()
        {
            var themes = new ThemeCollection();
            while (themes.HasRoom) themes.Save(themes.CreateCopy(Themes.Walnut));
            Assert.AreEqual(ThemeCollection.MaxOwn, themes.Own.Count);
            CollectionAssert.AllItemsAreUnique(themes.Own.Select(theme => theme.Id));

            themes.Delete(themes.Own[1]);
            themes.Save(themes.CreateCopy(Themes.Walnut));
            CollectionAssert.AllItemsAreUnique(themes.Own.Select(theme => theme.Id));
        }

        [Test]
        public void Collection_KeepsWalnut_ForPlayersWhoPickedIt()
        {
            Assert.AreSame(Themes.Walnut, ThemeCollection.FromJson("{\"current\":\"walnut\",\"own\":[]}").Current);
        }

        [TestCase(null)]
        [TestCase("")]
        [TestCase("not json")]
        [TestCase("{}")]
        [TestCase("{\"current\":\"gone\",\"own\":[{\"id\":\"own-1\",\"name\":\"x\",\"colors\":[\"#12\"]}]}")]
        [TestCase("{\"current\":\"midnight\",\"own\":[{\"id\":\"ocean\",\"name\":\"x\",\"colors\":[]}]}")]
        public void Collection_IgnoresDamagedData(string json)
        {
            ThemeCollection themes = ThemeCollection.FromJson(json);
            Assert.AreSame(Themes.Default, themes.Current);
            Assert.AreEqual(0, themes.Own.Count);
        }

        [TestCase("#1F5A3E", true)]
        [TestCase(" 1f5a3e ", true)]
        [TestCase("#1F5A3", false)]
        [TestCase("-1F5A3", false)]
        [TestCase("GGGGGG", false)]
        [TestCase(null, false)]
        public void TryParseHex_AcceptsSixDigits(string text, bool isValid)
        {
            Assert.AreEqual(isValid, ColorMath.TryParseHex(text, out Color color));
            if (isValid) Assert.AreEqual("#1F5A3E", ColorMath.ToHex(color));
        }
    }
}
