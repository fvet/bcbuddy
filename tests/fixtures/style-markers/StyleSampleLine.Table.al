table 50101 "Style Sample Line"
{
    fields
    {
        field(1; Id; Integer) { }
        field(2; Description; Text[100]) { }
        field(3; Value; Decimal) { }
        // The cell marker: applies to the Value cell
        field(4; CellMarker; Text[100]) { }
        // The row marker: applies to every cell of the row
        field(5; RowMarker; Text[100]) { }
    }
    keys
    {
        key(PK; Id) { Clustered = true; }
    }
}
