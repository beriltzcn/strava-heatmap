using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace StravaHeatmap.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddActivityLocation : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Location",
                table: "Activities",
                type: "TEXT",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Location",
                table: "Activities");
        }
    }
}
