page 50101 "Style Sample List"
{
    PageType = List;
    SourceTable = "Style Sample Line";
    layout
    {
        area(Content)
        {
            repeater(Lines)
            {
                field(Id; Rec.Id)
                {
                    ApplicationArea = All;
                }
                field(Description; Rec.Description)
                {
                    ApplicationArea = All;
                }
                // The source column, then its cell marker right after it
                field(Value; Rec.Value)
                {
                    ApplicationArea = All;
                }
                field(ValueCellStyle; Rec.CellMarker)
                {
                    ApplicationArea = All;
                    Caption = 'Value$CellStyle', Locked = true;
                    Editable = false;
                }
                // The row marker: colours the whole row
                field(RowStyle; Rec.RowMarker)
                {
                    ApplicationArea = All;
                    Caption = 'Row$RowStyle', Locked = true;
                    Editable = false;
                }
            }
        }
    }
    actions
    {
        area(Processing)
        {
            action(GenerateSamples)
            {
                Caption = 'Generate samples';
                ApplicationArea = All;
                Image = Create;

                trigger OnAction()
                begin
                    GenerateSampleData();
                end;
            }
        }
    }

    local procedure AddSample(var NextId: Integer; Description: Text; CellMarker: Text; RowMarker: Text)
    var
        StyleSampleLine: Record "Style Sample Line";
    begin
        NextId += 1;
        StyleSampleLine.Init();
        StyleSampleLine.Id := NextId;
        StyleSampleLine.Description := CopyStr(Description, 1, 100);
        StyleSampleLine.Value := NextId * 10;
        StyleSampleLine.CellMarker := CopyStr(CellMarker, 1, 100);
        StyleSampleLine.RowMarker := CopyStr(RowMarker, 1, 100);
        StyleSampleLine.Insert();
    end;

    local procedure GenerateSampleData()
    var
        StyleSampleLine: Record "Style Sample Line";
        NextId: Integer;
    begin
        // Replaces the samples: this table only holds sample data
        StyleSampleLine.DeleteAll();
        NextId := 0;

        // 1. Default styles: BC's own formatting, marker-free, then the flags
        AddSample(NextId, 'default: BC style, no marker', '', '');
        AddSample(NextId, 'bold', '~st=B~', '');
        AddSample(NextId, 'italic', '~st=I~', '');
        AddSample(NextId, 'underline', '~st=U~', '');
        AddSample(NextId, 'strikethrough', '~st=S~', '');
        AddSample(NextId, 'bold, italic, underline', '~st=BIU~', '');

        // 2. Icons: a warning, an important sign, coloured dots, and a few business symbols
        AddSample(NextId, 'icon: warning', '~pre=⚠~', '');
        AddSample(NextId, 'icon: important', '~pre=❗~', '');
        AddSample(NextId, 'dot: red', '~pre=🔴~', '');
        AddSample(NextId, 'dot: green', '~pre=🟢~', '');
        AddSample(NextId, 'dot: blue', '~pre=🔵~', '');
        AddSample(NextId, 'dot: yellow', '~pre=🟡~', '');
        AddSample(NextId, 'icon: check', '~pre=✔~', '');
        AddSample(NextId, 'icon: fire (after)', '~suf=🔥~', '');
        AddSample(NextId, 'icon: locked', '~pre=🔒~', '');
        AddSample(NextId, 'icon: shipped', '~pre=📦~', '');
        AddSample(NextId, 'icon: pending', '~pre=⏳~', '');

        // 3. Text colours that fit Business Central (ten)
        AddSample(NextId, 'text: #A4262C red', '~fg=#A4262C~', '');
        AddSample(NextId, 'text: #C50F1F red', '~fg=#C50F1F~', '');
        AddSample(NextId, 'text: #8A5A00 amber', '~fg=#8A5A00~', '');
        AddSample(NextId, 'text: #107C10 green', '~fg=#107C10~', '');
        AddSample(NextId, 'text: #0B6A0B dark green', '~fg=#0B6A0B~', '');
        AddSample(NextId, 'text: #005A9E blue', '~fg=#005A9E~', '');
        AddSample(NextId, 'text: #0078D4 blue (light)', '~fg=#0078D4~', '');
        AddSample(NextId, 'text: #5C2E91 purple', '~fg=#5C2E91~', '');
        AddSample(NextId, 'text: #004B50 teal', '~fg=#004B50~', '');
        AddSample(NextId, 'text: #605E5C grey', '~fg=#605E5C~', '');

        // 4. Background colours that fit Business Central (ten)
        AddSample(NextId, 'background: #FDE7E9 light red', '~bg=#FDE7E9~', '');
        AddSample(NextId, 'background: #FFF4CE light yellow', '~bg=#FFF4CE~', '');
        AddSample(NextId, 'background: #DFF6DD light green', '~bg=#DFF6DD~', '');
        AddSample(NextId, 'background: #DEECF9 light blue', '~bg=#DEECF9~', '');
        AddSample(NextId, 'background: #F3E8FF light purple', '~bg=#F3E8FF~', '');
        AddSample(NextId, 'background: #EDEBE9 light grey', '~bg=#EDEBE9~', '');
        AddSample(NextId, 'background: #E0F7F9 light teal', '~bg=#E0F7F9~', '');
        AddSample(NextId, 'background: #FFE8D6 light orange', '~bg=#FFE8D6~', '');
        AddSample(NextId, 'background: #E6F4EA light mint', '~bg=#E6F4EA~', '');
        AddSample(NextId, 'background: #FFF0F0 very light red', '~bg=#FFF0F0~', '');

        // 5. Cell sample: one cell with text colour and background together
        AddSample(NextId, 'cell: red on light red, bold', '~fg=#A4262C;bg=#FDE7E9;st=B~', '');
        AddSample(NextId, 'cell: green on light green', '~fg=#0B6A0B;bg=#DFF6DD~', '');
        AddSample(NextId, 'cell: blue on light blue, italic', '~fg=#005A9E;bg=#DEECF9;st=I~', '');

        // 6. Row sample: the whole row, one style at a time
        AddSample(NextId, 'row: yellow background', '', '~bg=#FFF4CE~');
        AddSample(NextId, 'row: blue text, struck through', '', '~fg=#005A9E;st=S~');
        AddSample(NextId, 'row: green text', '', '~fg=#107C10~');
        AddSample(NextId, 'row: green background', '', '~bg=#DFF6DD~');

        // 7. Mixed row combinations (row text colour, background, strikethrough)
        AddSample(NextId, 'mix row: red on light red', '', '~fg=#A4262C;bg=#FDE7E9~');
        AddSample(NextId, 'mix row: blue on light blue, struck', '', '~fg=#005A9E;bg=#DEECF9;st=S~');
        AddSample(NextId, 'mix row: purple on light purple', '', '~fg=#5C2E91;bg=#F3E8FF~');
        AddSample(NextId, 'mix row: grey on light grey, struck', '', '~fg=#605E5C;bg=#EDEBE9;st=S~');

        // 8. Mixed cell combinations (cell colour, background, flags and icon)
        AddSample(NextId, 'mix cell: overdue', '~fg=#A4262C;bg=#FDE7E9;st=B;pre=⚠~', '');
        AddSample(NextId, 'mix cell: approved', '~fg=#0B6A0B;bg=#DFF6DD;pre=✔~', '');
        AddSample(NextId, 'mix cell: pending', '~fg=#8A5A00;bg=#FFF4CE;pre=⏳~', '');
        AddSample(NextId, 'mix cell: info, italic', '~fg=#005A9E;bg=#DEECF9;st=I~', '');
        AddSample(NextId, 'mix cell: priority, bold underline, fire', '~fg=#5C2E91;bg=#F3E8FF;st=BU;suf=🔥~', '');

        Message('Generate samples: %1 rows.', NextId);
        CurrPage.Update(false);
    end;
}
