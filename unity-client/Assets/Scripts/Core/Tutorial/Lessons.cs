using System.Collections.Generic;

namespace DoubleCube.Core
{
    /// <summary>
    /// What the tutorial teaches. To add a lesson, add it here; the tests check that every position is
    /// complete and every play is legal. Text can't use long dashes or the one-character ellipsis.
    /// </summary>
    public static class Lessons
    {
        private const string StartWhite = "24x2 13x5 8x3 6x5";
        private const string StartBlack = "1x2 12x5 17x3 19x5";

        public static readonly IReadOnlyList<Lesson> All = new[]
        {
            new Lesson("moving", "Moving", "The goal, the dice, and doubles",
                new LessonStep
                {
                    Text = "You play the light checkers. Black plays the dark ones.",
                    White = StartWhite, Black = StartBlack,
                    Marks = new[] { 24, 13, 8, 6 }
                },
                new LessonStep
                {
                    Text = "Your checkers travel this way round, from the 24-point down to the 1-point. Black goes the other way.",
                    Arrow = new[] { 24, 13, 12, 1 }
                },
                new LessonStep
                {
                    Text = "Bring all 15 to your home board, points 1 to 6, and then take them off. Whoever finishes first wins.",
                    Marks = new[] { 1, 2, 3, 4, 5, 6 }
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Roll,
                    Text = "Every turn starts with the dice. Tap ROLL DICE.",
                    Dice = (4, 2)
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "Each die is one move. Use the 4: drag a checker from the 8-point to the 4-point.",
                    Play = "8/4",
                    Praise = "That's the 4 used.",
                    Nudge = "You could do that in a game. Here, go from the 8-point to the 4-point."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "Now the 2: move a checker from the 6-point to the 4-point.",
                    Play = "6/4",
                    Praise = "Nice. Two checkers side by side keep each other safe.",
                    Nudge = "You could do that in a game. Here, go from the 6-point to the 4-point."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.EndTurn,
                    Text = "Both dice are used. Tap END TURN to pass the dice to Black.",
                    Praise = "Well done. That was a whole turn."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "One checker can use both dice. With 6-5, take one from the 24-point all the way to the 13-point.",
                    White = StartWhite, Black = StartBlack, Dice = (6, 5),
                    Play = "24/18 18/13",
                    Praise = "Eleven points in one go.",
                    Nudge = "Use both dice on one checker: from the 24-point to the 13-point."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "Doubles count twice, so 3-3 gives you four moves of 3. Play them any way you like.",
                    White = StartWhite, Black = StartBlack, Dice = (3, 3),
                    Praise = "Four moves in one turn. That's why everyone likes doubles."
                }),

            new Lesson("blocking", "Blocking", "Points you can't land on, and building walls",
                new LessonStep
                {
                    Text = "Two or more Black checkers block a point. You can jump over it, but you can't land on it.",
                    White = StartWhite, Black = StartBlack,
                    Marks = new[] { 1, 12, 17, 19 }
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "A 5 from the 24-point is blocked. Play it from the 8-point instead, to the 3-point.",
                    White = StartWhite, Black = StartBlack, Dice = (5, 3),
                    Play = "8/3",
                    Praise = "Good, nothing in the way there.",
                    Nudge = "That's allowed, but let's use the 5 from the 8-point."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "Blocking works for you too. Use the 3 to put a second checker on the 3-point.",
                    Play = "6/3",
                    Praise = "Now Black can't land on your 3-point.",
                    Nudge = "That leaves your checker on the 3-point alone. Bring it company from the 6-point."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "You block five points in a row, 4 to 8. Use the 6 and the 5 to block the 3-point as well.",
                    White = "13x3 9 8x3 7x2 6x2 5x2 4x2", Black = StartBlack, Dice = (6, 5),
                    Play = "9/3 8/3",
                    Praise = "Six in a row.",
                    Nudge = "Aim both dice at the 3-point: one checker from the 9-point and one from the 8-point."
                },
                new LessonStep
                {
                    Text = "No roll can jump a wall of six. Black's two checkers behind it are stuck until you open it.",
                    Marks = new[] { 3, 4, 5, 6, 7, 8 }
                },
                new LessonStep
                {
                    Text = "One rule to remember: use both dice if you can. If only one can be played, use the higher. If none can, your turn is over."
                }),

            new Lesson("hitting", "Hitting", "Sending checkers back, and entering again",
                new LessonStep
                {
                    Text = "A checker alone on a point is called a blot. Black has left two of them here.",
                    White = StartWhite, Black = "1 4 12x5 17x3 19x5",
                    Marks = new[] { 1, 4 }
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "Land on a blot to hit it. Bring two checkers to the 4-point, from the 8-point and the 6-point.",
                    White = StartWhite, Black = "1 4 12x5 17x3 19x5", Dice = (4, 2),
                    Play = "8/4 6/4",
                    Praise = "A hit! Black's checker goes to the bar, in the middle of the board.",
                    Nudge = "Bring both checkers to the 4-point: one from the 8-point, one from the 6-point."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Watch,
                    Text = "Black must enter from the bar before anything else. A 6 or a 4 needs your 6-point or 4-point.",
                    Dice = (6, 4),
                    Praise = "Both are blocked, so Black loses the whole turn."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "Now you're on the bar. A 6 is blocked, but a 3 enters on the 22-point. Move your checker there.",
                    White = "bar 24 13x5 8x3 6x5", Black = StartBlack, Dice = (6, 3),
                    Play = "bar/22",
                    Praise = "You're back in.",
                    Nudge = "Just enter for now: from the bar to the 22-point."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "With nobody left on the bar, you can use the 6 with any checker you like.",
                    Praise = "That's hitting and entering. A hit checker starts its whole trip again."
                }),

            new Lesson("bearing-off", "Bearing off", "Taking your checkers home and off",
                new LessonStep
                {
                    Text = "All your checkers are in your home board, so you may start taking them off.",
                    White = "6x2 5x3 4x3 3x3 2x2 1x2", Black = "19x5 20x4 21x3 22x3",
                    Marks = new[] { 1, 2, 3, 4, 5, 6 }
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "A 5 takes a checker off the 5-point. Drag it to the tray on the right.",
                    White = "6x2 5x3 4x3 3x3 2x2 1x2", Black = "19x5 20x4 21x3 22x3", Dice = (5, 3),
                    Play = "5/off",
                    Praise = "One off, fourteen to go.",
                    Nudge = "That's allowed, but taking one off is faster. Drag from the 5-point to the tray."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "The 3 works the same way. Take one off the 3-point.",
                    Play = "3/off",
                    Praise = "Two off in one turn.",
                    Nudge = "That's allowed, but taking one off is faster. Drag from the 3-point to the tray."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "Here you have nothing on the 6 or the 5. High dice then take off your highest checkers, so take off both 4s.",
                    White = "4x2 3x2 2 1x2 offx8", Black = "19x5 20x4 21x3 22x3", Dice = (6, 5),
                    Play = "4/off 4/off",
                    Praise = "High rolls are never wasted.",
                    Nudge = "Take both checkers off the 4-point."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "The 5-point is empty, but you still have checkers on the 6-point. So the 5 has to move one: 6 to 1.",
                    White = "6x2 4x2 2x2 offx9", Black = "19x5 20x4 21x3 22x3", Dice = (5, 4),
                    Play = "6/1",
                    Praise = "Right, a checker further back goes first.",
                    Nudge = "Start with the 5: move from the 6-point to the 1-point."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "Now use the 4 to take one off the 4-point.",
                    Play = "4/off",
                    Praise = "If you're hit while doing this, that checker must come all the way home before you take off more.",
                    Nudge = "That's allowed, but taking one off is faster. Drag from the 4-point to the tray."
                }),

            new Lesson("gammons", "Gammons", "Three ways to win, and saving yourself",
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "Two checkers left, and a roll that takes off both. Win the game!",
                    White = "2 1 offx13", Black = "19x5 20x4 21x3 22x2 off", Dice = (6, 2),
                    Play = "2/off 1/off",
                    Praise = "You win! Black had already taken one off, so it's a single game: 1 point."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "The same again, but look at Black's tray: nothing is off yet. Finish the game.",
                    White = "2 1 offx13", Black = "19x5 20x4 21x3 22x3", Dice = (6, 2),
                    Play = "2/off 1/off",
                    Praise = "That's a gammon. It's worth double: 2 points."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Choice,
                    Text = "Here you've won, Black has nothing off, and one Black checker is still in your home board. What is it worth?",
                    White = "offx15", Black = "3 19x5 20x4 21x3 22x2",
                    Marks = new[] { 3 },
                    Answers = new[] { "2 POINTS", "3 POINTS" }, RightAnswer = 1,
                    Praise = "Yes, a backgammon: 3 points. It also counts when the checker is on the bar.",
                    Nudge = "A bit more. Being caught in your home board makes it worse than a gammon."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Move,
                    Text = "Now Black is about to win and you have nothing off. Use the 5 to take one off and avoid the gammon.",
                    White = "6x5 5x5 4x4 3", Black = "24 offx14", Dice = (5, 1),
                    Play = "5/off",
                    Praise = "Saved. One checker off means you can only lose a single game.",
                    Nudge = "You need one checker off right now. Drag from the 5-point to the tray."
                }),

            new Lesson("cube", "The doubling cube", "Raising the stakes, and when to accept",
                new LessonStep
                {
                    Text = "This is the doubling cube. It shows what the game is worth. At the start it reads 64, which means 1.",
                    White = "8x2 7 6x4 5x4 4x3 3", Black = "15 17x2 18x2 19x4 20x3 21x2 22", Cube = true
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Double,
                    Text = "You're ahead in this race. Before rolling, you may offer to double the stakes. Tap DOUBLE, or tap the cube.",
                    Praise = "You offer to play for 2 points.",
                    Nudge = "Double first. Once you roll, the chance is gone for this turn."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Watch,
                    Text = "Black can accept, or give up and lose 1 point.",
                    BlackAccepts = true,
                    Praise = "Black accepts and takes the cube. The game is worth 2, and only Black may double next."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Choice,
                    Text = "In another game Black doubles, and you're only a little behind. Accept and play for 2 points, or drop and lose 1?",
                    White = "10 8x2 7x2 6x4 5x3 4x2 3", Black = "17x2 18 19x4 20x4 21x3 22", Cube = true, BlackDoubles = true,
                    Answers = new[] { "ACCEPT", "DROP" }, RightAnswer = 0,
                    Praise = "Right. Accept if you'd win at least one game in four. The cube is yours now.",
                    Nudge = "You're still in this. Dropping gives away a point you could win back."
                },
                new LessonStep
                {
                    Kind = LessonStepKind.Choice,
                    Text = "And here Black doubles with only six checkers left, while yours are far from home. Accept or drop?",
                    White = "13x2 8x3 6x5 5x3 4x2", Black = "22x2 23x2 24x2 offx9", Cube = true, BlackDoubles = true,
                    Answers = new[] { "ACCEPT", "DROP" }, RightAnswer = 1,
                    Praise = "Right. You'd almost never win this, so losing 1 point is better than losing 2.",
                    Nudge = "There's hardly a chance to win from here, and accepting would cost you 2 points."
                },
                new LessonStep
                {
                    Text = "That's the whole game. In a match you keep playing until someone has enough points."
                })
        };
    }
}
