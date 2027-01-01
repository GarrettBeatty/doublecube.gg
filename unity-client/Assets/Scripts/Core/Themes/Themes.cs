using System.Linq;

namespace DoubleCube.Core
{
    /// <summary>The themes that come with the game.</summary>
    public static class Themes
    {
        /// <summary>What the game and the website look like until the player picks a theme.</summary>
        public static readonly Theme Default = Create("midnight", "Midnight",
            table: "#10131F", frame: "#1B2140", board: "#2A3566", lightPoints: "#A9B8E0", darkPoints: "#6A4FA3",
            lightCheckers: "#EEF2FF", darkCheckers: "#171826", accent: "#C3CCE8");

        /// <summary>The original look. Every shade in <see cref="Palette"/> was picked by hand for this one.</summary>
        public static readonly Theme Walnut = Create("walnut", "Walnut",
            table: "#261A12", frame: "#361B0C", board: "#1F5A3E", lightPoints: "#E2CAA0", darkPoints: "#923D30",
            lightCheckers: "#F7F0E0", darkCheckers: "#28272A", accent: "#D4A543");

        public static readonly Theme[] BuiltIn =
        {
            Default,
            Walnut,
            Create("ocean", "Ocean",
                table: "#0E2430", frame: "#123C4F", board: "#1C6B7A", lightPoints: "#E8DCC0", darkPoints: "#174258",
                lightCheckers: "#FBF6EA", darkCheckers: "#B5452F", accent: "#E8B27D"),
            Create("nordic", "Nordic",
                table: "#8E9AA0", frame: "#C9A77C", board: "#C6CECB", lightPoints: "#F1EDE4", darkPoints: "#5F8291",
                lightCheckers: "#FFFFFF", darkCheckers: "#2F3A40", accent: "#B98A4E"),
            Create("casino", "Casino",
                table: "#1A0C0E", frame: "#33120F", board: "#7A1F2B", lightPoints: "#E8D3A8", darkPoints: "#2B1719",
                lightCheckers: "#F8F0E2", darkCheckers: "#1E1C20", accent: "#D8B04C"),
            Create("graphite", "Graphite",
                table: "#17181A", frame: "#2A2C30", board: "#474C54", lightPoints: "#A9AFB8", darkPoints: "#25272B",
                lightCheckers: "#F2F3F5", darkCheckers: "#121315", accent: "#C0C6CF"),
            Create("desert", "Desert",
                table: "#2E1D14", frame: "#6B3B22", board: "#C08A55", lightPoints: "#F1DDB5", darkPoints: "#8A4526",
                lightCheckers: "#FFF6E3", darkCheckers: "#3A2118", accent: "#E9C46A"),
            Create("blossom", "Blossom",
                table: "#2B1A22", frame: "#6A3A4A", board: "#D9A3B2", lightPoints: "#FBE9EC", darkPoints: "#9C4A68",
                lightCheckers: "#FFFAF7", darkCheckers: "#4A2236", accent: "#E8B9A0"),
            Create("contrast", "High Contrast",
                table: "#000000", frame: "#1A1A1A", board: "#4B5560", lightPoints: "#8DB4EC", darkPoints: "#8A4A10",
                lightCheckers: "#FFFFFF", darkCheckers: "#000000", accent: "#FFD400")
        };

        public static Theme FindBuiltIn(string id)
        {
            return BuiltIn.FirstOrDefault(theme => theme.Id == id);
        }

        private static Theme Create(string id, string name, string table, string frame, string board, string lightPoints,
            string darkPoints, string lightCheckers, string darkCheckers, string accent)
        {
            return new Theme(id, name, new[]
            {
                ColorMath.Hex(table), ColorMath.Hex(frame), ColorMath.Hex(board), ColorMath.Hex(lightPoints),
                ColorMath.Hex(darkPoints), ColorMath.Hex(lightCheckers), ColorMath.Hex(darkCheckers), ColorMath.Hex(accent)
            });
        }
    }
}
