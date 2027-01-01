import type { Lesson } from "./runner";

// What the lessons teach. To add one, add it here: the tests check that every position is complete and every play legal.
// An ID is how progress is saved and how the website links to a lesson, so it must never change.

const START_WHITE = "24x2 13x5 8x3 6x5";
const START_BLACK = "1x2 12x5 17x3 19x5";

export const LESSONS: readonly Lesson[] = [
  { id: "moving", title: "Moving", summary: "The goal, the dice, and doubles", steps: [
    {
      text: "You play the light checkers. Black plays the dark ones.",
      white: START_WHITE, black: START_BLACK,
      marks: [24, 13, 8, 6]
    },
    {
      text: "Your checkers travel this way round, from the 24-point down to the 1-point. Black goes the other way.",
      arrow: [24, 13, 12, 1]
    },
    {
      text: "Bring all 15 to your home board, points 1 to 6, and then take them off. Whoever finishes first wins.",
      marks: [1, 2, 3, 4, 5, 6]
    },
    {
      kind: "roll",
      text: "Every turn starts with the dice. Tap Roll.",
      dice: [4, 2]
    },
    {
      kind: "move",
      text: "Each die is one move. Use the 4: drag a checker from the 8-point to the 4-point.",
      play: "8/4",
      praise: "That's the 4 used.",
      nudge: "You could do that in a game. Here, go from the 8-point to the 4-point."
    },
    {
      kind: "move",
      text: "Now the 2: move a checker from the 6-point to the 4-point.",
      play: "6/4",
      praise: "Nice. Two checkers side by side keep each other safe.",
      nudge: "You could do that in a game. Here, go from the 6-point to the 4-point."
    },
    {
      kind: "endTurn",
      text: "Both dice are used. Tap Done to pass the dice to Black.",
      praise: "Well done. That was a whole turn."
    },
    {
      kind: "move",
      text: "One checker can use both dice. With 6-5, take one from the 24-point all the way to the 13-point.",
      white: START_WHITE, black: START_BLACK, dice: [6, 5],
      play: "24/18 18/13",
      praise: "Eleven points in one go.",
      nudge: "Use both dice on one checker: from the 24-point to the 13-point."
    },
    {
      kind: "move",
      text: "Doubles count twice, so 3-3 gives you four moves of 3. Play them any way you like.",
      white: START_WHITE, black: START_BLACK, dice: [3, 3],
      praise: "Four moves in one turn. That's why everyone likes doubles."
    },
  ] },
  { id: "blocking", title: "Blocking", summary: "Points you can't land on, and building walls", steps: [
    {
      text: "Two or more Black checkers block a point. You can jump over it, but you can't land on it.",
      white: START_WHITE, black: START_BLACK,
      marks: [1, 12, 17, 19]
    },
    {
      kind: "move",
      text: "A 5 from the 24-point is blocked. Play it from the 8-point instead, to the 3-point.",
      white: START_WHITE, black: START_BLACK, dice: [5, 3],
      play: "8/3",
      praise: "Good, nothing in the way there.",
      nudge: "That's allowed, but let's use the 5 from the 8-point."
    },
    {
      kind: "move",
      text: "Blocking works for you too. Use the 3 to put a second checker on the 3-point.",
      play: "6/3",
      praise: "Now Black can't land on your 3-point.",
      nudge: "That leaves your checker on the 3-point alone. Bring it company from the 6-point."
    },
    {
      kind: "move",
      text: "You block five points in a row, 4 to 8. Use the 6 and the 5 to block the 3-point as well.",
      white: "13x3 9 8x3 7x2 6x2 5x2 4x2", black: START_BLACK, dice: [6, 5],
      play: "9/3 8/3",
      praise: "Six in a row.",
      nudge: "Aim both dice at the 3-point: one checker from the 9-point and one from the 8-point."
    },
    {
      text: "No roll can jump a wall of six. Black's two checkers behind it are stuck until you open it.",
      marks: [3, 4, 5, 6, 7, 8]
    },
    {
      text: "One rule to remember: use both dice if you can. If only one can be played, use the higher. If none can, your turn is over."
    },
  ] },
  { id: "hitting", title: "Hitting", summary: "Sending checkers back, and entering again", steps: [
    {
      text: "A checker alone on a point is called a blot. Black has left two of them here.",
      white: START_WHITE, black: "1 4 12x5 17x3 19x5",
      marks: [1, 4]
    },
    {
      kind: "move",
      text: "Land on a blot to hit it. Bring two checkers to the 4-point, from the 8-point and the 6-point.",
      white: START_WHITE, black: "1 4 12x5 17x3 19x5", dice: [4, 2],
      play: "8/4 6/4",
      praise: "A hit! Black's checker goes to the bar, in the middle of the board.",
      nudge: "Bring both checkers to the 4-point: one from the 8-point, one from the 6-point."
    },
    {
      kind: "watch",
      text: "Black must enter from the bar before anything else. A 6 or a 4 needs your 6-point or 4-point.",
      dice: [6, 4],
      praise: "Both are blocked, so Black loses the whole turn."
    },
    {
      kind: "move",
      text: "Now you're on the bar. A 6 is blocked, but a 3 enters on the 22-point. Move your checker there.",
      white: "bar 24 13x5 8x3 6x5", black: START_BLACK, dice: [6, 3],
      play: "bar/22",
      praise: "You're back in.",
      nudge: "Just enter for now: from the bar to the 22-point."
    },
    {
      kind: "move",
      text: "With nobody left on the bar, you can use the 6 with any checker you like.",
      praise: "That's hitting and entering. A hit checker starts its whole trip again."
    },
  ] },
  { id: "bearing-off", title: "Bearing off", summary: "Taking your checkers home and off", steps: [
    {
      text: "All your checkers are in your home board, so you may start taking them off.",
      white: "6x2 5x3 4x3 3x3 2x2 1x2", black: "19x5 20x4 21x3 22x3",
      marks: [1, 2, 3, 4, 5, 6]
    },
    {
      kind: "move",
      text: "A 5 takes a checker off the 5-point. Drag it to the tray on the right.",
      white: "6x2 5x3 4x3 3x3 2x2 1x2", black: "19x5 20x4 21x3 22x3", dice: [5, 3],
      play: "5/off",
      praise: "One off, fourteen to go.",
      nudge: "That's allowed, but taking one off is faster. Drag from the 5-point to the tray."
    },
    {
      kind: "move",
      text: "The 3 works the same way. Take one off the 3-point.",
      play: "3/off",
      praise: "Two off in one turn.",
      nudge: "That's allowed, but taking one off is faster. Drag from the 3-point to the tray."
    },
    {
      kind: "move",
      text: "Here you have nothing on the 6 or the 5. High dice then take off your highest checkers, so take off both 4s.",
      white: "4x2 3x2 2 1x2 offx8", black: "19x5 20x4 21x3 22x3", dice: [6, 5],
      play: "4/off 4/off",
      praise: "High rolls are never wasted.",
      nudge: "Take both checkers off the 4-point."
    },
    {
      kind: "move",
      text: "The 5-point is empty, but you still have checkers on the 6-point. So the 5 has to move one: 6 to 1.",
      white: "6x2 4x2 2x2 offx9", black: "19x5 20x4 21x3 22x3", dice: [5, 4],
      play: "6/1",
      praise: "Right, a checker further back goes first.",
      nudge: "Start with the 5: move from the 6-point to the 1-point."
    },
    {
      kind: "move",
      text: "Now use the 4 to take one off the 4-point.",
      play: "4/off",
      praise: "If you're hit while doing this, that checker must come all the way home before you take off more.",
      nudge: "That's allowed, but taking one off is faster. Drag from the 4-point to the tray."
    },
  ] },
  { id: "gammons", title: "Gammons", summary: "Three ways to win, and saving yourself", steps: [
    {
      kind: "move",
      text: "Two checkers left, and a roll that takes off both. Win the game!",
      white: "2 1 offx13", black: "19x5 20x4 21x3 22x2 off", dice: [6, 2],
      play: "2/off 1/off",
      praise: "You win! Black had already taken one off, so it's a single game: 1 point."
    },
    {
      kind: "move",
      text: "The same again, but look at Black's tray: nothing is off yet. Finish the game.",
      white: "2 1 offx13", black: "19x5 20x4 21x3 22x3", dice: [6, 2],
      play: "2/off 1/off",
      praise: "That's a gammon. It's worth double: 2 points."
    },
    {
      kind: "choice",
      text: "Here you've won, Black has nothing off, and one Black checker is still in your home board. What is it worth?",
      white: "offx15", black: "3 19x5 20x4 21x3 22x2",
      marks: [3],
      answers: ["2 points", "3 points"], rightAnswer: 1,
      praise: "Yes, a backgammon: 3 points. It also counts when the checker is on the bar.",
      nudge: "A bit more. Being caught in your home board makes it worse than a gammon."
    },
    {
      kind: "move",
      text: "Now Black is about to win and you have nothing off. Use the 5 to take one off and avoid the gammon.",
      white: "6x5 5x5 4x4 3", black: "24 offx14", dice: [5, 1],
      play: "5/off",
      praise: "Saved. One checker off means you can only lose a single game.",
      nudge: "You need one checker off right now. Drag from the 5-point to the tray."
    },
  ] },
  { id: "cube", title: "The doubling cube", summary: "Raising the stakes, and when to accept", steps: [
    {
      text: "This is the doubling cube. It shows what the game is worth. At the start it reads 64, which means 1.",
      white: "8x2 7 6x4 5x4 4x3 3", black: "15 17x2 18x2 19x4 20x3 21x2 22", cube: true
    },
    {
      kind: "double",
      text: "You're ahead in this race. Before rolling, you may offer to double the stakes. Tap Double, or tap the cube.",
      praise: "You offer to play for 2 points.",
      nudge: "Double first. Once you roll, the chance is gone for this turn."
    },
    {
      kind: "watch",
      text: "Black can take the double and play on, or drop it and lose 1 point.",
      blackAccepts: true,
      praise: "Black takes it, and the cube with it. The game is worth 2, and only Black may double next."
    },
    {
      kind: "choice",
      text: "In another game Black doubles, and you're only a little behind. Take it and play for 2 points, or drop and lose 1?",
      white: "10 8x2 7x2 6x4 5x3 4x2 3", black: "17x2 18 19x4 20x4 21x3 22", cube: true, blackDoubles: true,
      answers: ["Take", "Drop"], rightAnswer: 0,
      praise: "Right. Take if you'd win at least one game in four. The cube is yours now.",
      nudge: "You're still in this. Dropping gives away a point you could win back."
    },
    {
      kind: "choice",
      text: "And here Black doubles with only six checkers left, while yours are far from home. Take or drop?",
      white: "13x2 8x3 6x5 5x3 4x2", black: "22x2 23x2 24x2 offx9", cube: true, blackDoubles: true,
      answers: ["Take", "Drop"], rightAnswer: 1,
      praise: "Right. You'd almost never win this, so losing 1 point is better than losing 2.",
      nudge: "There's hardly a chance to win from here, and taking would cost you 2 points."
    },
    {
      text: "That's the whole game. In a match you keep playing until someone has enough points."
    },
  ] }
];
