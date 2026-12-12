// Sample for the style markers feature (beta, not documented for users).
//
// An AL app adds a companion column next to the column it colours. The
// companion's text is the marker; BC Buddy reads that text in the browser,
// colours the source column and hides the companion. The app does not need
// any BC Buddy code or settings.
//
// Naming (the browser finds the columns by their captions):
//   - The companion caption is '<Column>$CellStyle' (one cell) or
//     '$RowStyle' (the whole row), locked so translation cannot change it.
//   - Use each caption once per page. Two identical captions on one grid are
//     skipped by BC Buddy (fail closed): no colour from either.
//   - Keep the companion next to its column, so it can be seen in the grid.
//
// Marker grammar (anything else gets no styling):
//   ~key=value;key=value~
//   fg=<colour>, bg=<colour>   #RRGGBB, or a CSS colour name (red, green, ...)
//   st=<flags>                 any of B (bold), I (italic), U (underline),
//                              S (strikethrough)
//   pre=<emoji>, suf=<emoji>   one emoji, at most 4 characters
//
// Examples of markers this page sends:
//   ~fg=#A4262C~                  dark red text
//   ~bg=#DFF6DD~                  light green background
//   ~fg=#A4262C;bg=#FFF4CE;st=B~  red bold text on light amber
//   ~pre=⚠;suf=🔥~                warning before, fire after
//
// Full overview (illustrative; not all of these are applied on this page).
//
// Colours:
//   ~fg=red~                      a CSS colour name
//   ~fg=rebeccapurple~            any CSS colour name from the fixed list
//   ~fg=#107C10~                  #RRGGBB (hex, upper or lower case)
//   ~bg=yellow~                   a background from a name
//   ~bg=#FFF4CE~                  a background from hex
//   ~fg=#005A9E;bg=#DEECF9~       text and background together
//
// Flags (any combination, in any order):
//   ~st=B~                        bold
//   ~st=I~                        italic
//   ~st=U~                        underline
//   ~st=S~                        strikethrough
//   ~st=BIU~                      bold, italic and underline
//   ~st=BS~                       bold and strikethrough
//
// Symbols (one emoji each; BC Buddy places them):
//   ~pre=⚠~                       before the value
//   ~suf=🔥~                      after the value
//   ~pre=🔒;suf=✔~                both
//   ~pre=📦~                      shipped
//
//
// Row markers (on a $RowStyle companion; the whole row takes them):
//   ~bg=#FFF4CE~                  a row in amber
//   ~fg=#005A9E;st=S~             a row in blue, struck through
//   ~pre=✔~ a row with a check mark
//
// Combinations (a realistic ERP case):
//   ~fg=#A4262C;bg=#FDE7E9;st=B;pre=⚠;suf=🔥~   overdue, urgent
//   ~fg=#107C10;bg=#DFF6DD;pre=✔~               approved
//   ~fg=#8A5A00;bg=#FFF4CE;pre=⏳~              pending
//   ~pre=🔒~                                    locked period
//   ~st=S;fg=#605E5C~                           cancelled
//
// Not accepted (no styling for the cell; the text stays visible):
//   ~fg=notacolour~               unknown name
//   ~fg=#GG0000~                  bad hex
//   ~fg=url(x)~                   CSS functions are not allowed
//   ~st=bold~                     flags are letters, not words
//   ~pre=hello~                   a symbol is one emoji
//   ~pre=<b>~                     no markup
//   ~pre=⚠🔥✔~                    more than one symbol
//   ~color=red~                   unknown key
//   ~fg=red~x                     text after the closing tilde
//
// Rules BC Buddy applies (the app does not need to do anything for them):
//   - A marker sets only the properties it names; the rest stays BC's own.
//   - A selected row keeps BC's selection colour.
//   - Text below 4.5:1 contrast on its background becomes black or white.
//
// The companion columns are visible in AL. BC Buddy collapses them to zero
// width when the switch is on; without it they show their marker text.

pageextension 50120 "Style Markers Sample" extends "Sales Order Subform"
{
    layout
    {
        addafter("Line Amount")
        {
            // The marker for Line Amount: red under 10, green up to 100, bold above.
            field(LineAmountCellStyle; LineAmountMarker(Rec."Line Amount"))
            {
                ApplicationArea = All;
                Caption = 'Line Amount$CellStyle', Locked = true;
                Editable = false;
            }
        }
    }

    local procedure LineAmountMarker(Value: Decimal): Text
    begin
        if Value < 10 then
            exit('~fg=#A4262C~');
        if Value <= 100 then
            exit('~bg=#DFF6DD~');
        exit('~st=B~');
    end;
}

// Tags (chips). The source column shows its value as chips when the companion
// after it carries the bare word `tags`. A tag list is separated by , ; or |
// (spaces around them are trimmed). Illustrative layout:
//
//   field(ItemTags; Rec."Description 2")           // the source value, e.g. "urgent; overdue"
//   {
//       ApplicationArea = All;
//       Caption = 'Tags';
//       Editable = false;
//   }
//   field(ItemTagsCellStyle; TagsMarker)            // the companion, right after its source
//   {
//       ApplicationArea = All;
//       Caption = 'Tags$CellStyle', Locked = true;
//       Editable = false;
//   }
//
//   procedure TagsMarker(): Text
//   begin
//       exit('~tags~');                             // chips only; ~tags;bg=#DFF6DD~ adds a colour
//   end;
//
// Result: "urgent; overdue" shows as two chips. The value is unchanged for
// copy and export. Values other than the bare word (~tags=chip~) get no chips.
