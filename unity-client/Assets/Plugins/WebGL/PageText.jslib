// Text that the game's font can't show, drawn and typed with the fonts on the player's device. So no font has to be
// downloaded, and the browser takes care of joining letters and of text that runs from right to left.
mergeInto(LibraryManager.library, {
  // Draws text in white and returns where it is: the width, height, and left and top margin as four whole numbers, then
  // the pixels from the bottom row up. Sizes are in pixels. alignX and alignY are 0, 1 or 2, from the left and the top.
  // Text that doesn't fit gets smaller, but never below minSize. Free the result with OB_FreeText.
  OB_DrawText__deps: ["malloc"],
  OB_DrawText: function (textPtr, boxWidth, boxHeight, maxSize, minSize, bold, italic, alignX, alignY, wraps) {
    var text = UTF8ToString(textPtr);
    var canvas = document.createElement("canvas");
    var context = canvas.getContext("2d", { willReadFrequently: true });
    var setFont = function (size) {
      // The game's own font is Liberation Sans, and Arial has the same widths.
      context.font = (italic ? "italic " : "") + (bold ? "bold " : "") + size + 'px "Liberation Sans", Arial, Helvetica, sans-serif';
      context.direction = "ltr";
      context.fillStyle = "#fff";
      context.textBaseline = "alphabetic";
    };
    var widthOf = function (line) { return context.measureText(line).width; };
    var characters = function (word) {
      if (typeof Intl === "undefined" || !Intl.Segmenter) return Array.from(word);
      return Array.from(new Intl.Segmenter().segment(word), function (part) { return part.segment; });
    };

    var breakLines = function () {
      if (!wraps) return text.split("\n");
      var lines = [];
      text.split("\n").forEach(function (paragraph) {
        var line = "";
        paragraph.split(/(?<= )(?! )/).forEach(function (word) {
          if (widthOf((line + word).trimEnd()) <= boxWidth) {
            line += word;
            return;
          }
          if (line) lines.push(line.trimEnd());
          line = "";
          if (widthOf(word.trimEnd()) <= boxWidth) {
            line = word;
            return;
          }
          characters(word).forEach(function (character) {
            if (line && widthOf(line + character) > boxWidth) {
              lines.push(line);
              line = "";
            }
            line += character;
          });
        });
        lines.push(line.trimEnd());
      });
      return lines;
    };

    // Liberation Sans' own measures, so that lines sit where the game's font would put them.
    var ASCENT = 0.905, LINE = 1.149;
    var size = maxSize;
    setFont(size);
    var lines = breakLines();
    while (size > minSize && lines.length * LINE * size > boxHeight) {
      size = Math.max(minSize, size - 1);
      setFont(size);
      lines = breakLines();
    }

    // Keeps a right-to-left name from swapping places with the numbers and names around it.
    var rtl = "[\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFC]+";
    var rtlName = new RegExp(rtl + "(?:[ '.-]" + rtl + ")*", "g");
    lines = lines.map(function (line) { return line.replace(rtlName, "\u2067$&\u2069"); });

    var textHeight = lines.length * LINE * size;
    var textWidth = Math.max.apply(null, lines.map(widthOf));
    var marginX = Math.ceil(size / 2 + Math.max(0, textWidth - boxWidth));
    var marginY = Math.ceil(size / 2 + Math.max(0, textHeight - boxHeight));
    var width = (canvas.width = Math.ceil(boxWidth) + 2 * marginX);
    var height = (canvas.height = Math.ceil(boxHeight) + 2 * marginY);
    setFont(size); // Resizing the canvas forgot it.
    lines.forEach(function (line, i) {
      var x = marginX + ((boxWidth - widthOf(line)) * alignX) / 2;
      var y = marginY + ((boxHeight - textHeight) * alignY) / 2 + (i * LINE + ASCENT) * size;
      context.fillText(line, Math.round(x), Math.round(y));
    });

    var pixels = context.getImageData(0, 0, width, height).data;
    // White even where nothing is drawn, or the edges would turn dark when the texture is smoothed.
    for (var p = 0; p < pixels.length; p += 4) {
      if (pixels[p + 3] === 0) pixels[p] = pixels[p + 1] = pixels[p + 2] = 255;
    }
    var result = _malloc(16 + pixels.length);
    HEAP32.set([width, height, marginX, marginY], result >> 2);
    var stride = width * 4;
    for (var row = 0; row < height; row++) {
      HEAPU8.set(pixels.subarray(row * stride, (row + 1) * stride), result + 16 + (height - 1 - row) * stride);
    }
    return result;
  },

  OB_FreeText__deps: ["free"],
  OB_FreeText: function (ptr) {
    _free(ptr);
  },

  // Opens a text field of the page's own on top of the game's, because Unity's knows nothing of input
  // methods for Chinese, Japanese and Korean, or of text from right to left. The place is in fractions of the game's size.
  // When it sends, Enter hands over the text and leaves the field open for more. Otherwise Enter closes it.
  OB_OpenTextField: function (objectPtr, valuePtr, maxLength, left, top, width, height, fontSize, colorPtr, sends) {
    var objectName = UTF8ToString(objectPtr);
    if (window.__obTextField) window.__obTextField.remove();
    var canvas = document.getElementById("canvas");
    var field = (window.__obTextField = document.createElement("input"));
    field.type = "text";
    field.maxLength = maxLength;
    field.value = UTF8ToString(valuePtr);
    field.autocomplete = "off";
    field.spellcheck = false;
    field.dir = "auto";
    field.style.cssText =
      "position:absolute;box-sizing:border-box;margin:0;padding:0;border:0;outline:none;background:none;" +
      'font-family:"Liberation Sans",Arial,Helvetica,sans-serif;text-align:left;';
    field.style.color = UTF8ToString(colorPtr);
    field.style.left = left * 100 + "%";
    field.style.top = top * 100 + "%";
    field.style.width = width * 100 + "%";
    field.style.height = height * 100 + "%";
    field.style.fontSize = fontSize * canvas.clientHeight + "px";

    field.addEventListener("input", function () {
      SendMessage(objectName, "HandlePageInput", field.value);
    });
    field.addEventListener("keydown", function (event) {
      // While an input method is open, Enter chooses a suggestion.
      if (event.isComposing) return;
      if (event.key === "Enter" && sends) {
        var typed = field.value;
        field.value = "";
        SendMessage(objectName, "HandlePageInputSent", typed);
      } else if (event.key === "Enter" || event.key === "Escape") field.blur();
    });
    // Otherwise the game would take the keys for itself.
    ["keydown", "keypress", "keyup"].forEach(function (type) {
      field.addEventListener(type, function (event) { event.stopPropagation(); });
    });
    var close = function () {
      window.removeEventListener("resize", close);
      if (window.__obTextField !== field) return;
      window.__obTextField = null;
      field.remove();
      SendMessage(objectName, "HandlePageInputClosed");
    };
    field.addEventListener("blur", close);
    window.addEventListener("resize", close);

    canvas.parentNode.appendChild(field);
    field.focus();
    field.select();
  },

  OB_CloseTextField: function () {
    var field = window.__obTextField;
    window.__obTextField = null;
    if (field) field.remove();
  }
});
