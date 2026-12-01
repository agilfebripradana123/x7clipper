<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('projects', function (Blueprint $table) {
            $table->string('content_mode', 20)->default('regular');
        });

        Schema::table('clips', function (Blueprint $table) {
            $table->string('moment_type', 32)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('projects', function (Blueprint $table) {
            $table->dropColumn('content_mode');
        });

        Schema::table('clips', function (Blueprint $table) {
            $table->dropColumn('moment_type');
        });
    }
};
