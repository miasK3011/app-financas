// This file is required for Expo/React Native SQLite migrations - https://orm.drizzle.team/quick-sqlite/expo

import journal from './meta/_journal.json';
import m0000 from './0000_loose_harpoon.sql';
import m0001 from './0001_bumpy_metal_master.sql';
import m0002 from './0002_peaceful_blade.sql';
import m0003 from './0003_light_betty_ross.sql';
import m0004 from './0004_clumsy_toad_men.sql';
import m0005 from './0005_open_finance.sql';
import m0006 from './0006_data_original_parcela.sql';

  export default {
    journal,
    migrations: {
      m0000,
m0001,
m0002,
m0003,
m0004,
m0005,
m0006
    }
  }
  